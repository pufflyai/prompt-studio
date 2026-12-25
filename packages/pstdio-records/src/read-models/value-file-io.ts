import { createHash, randomUUID } from "node:crypto";
import { closeSync, fstatSync, linkSync, lstatSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { link, mkdir, open, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { canonicalJson, jsonSchema } from "pst-sync-contracts";
import type { Json } from "../core/types";

export interface ModelValueRef {
  sha256: string;
  byteLength: number;
}
export class ModelValueUnavailable extends Error {
  readonly code = "model_not_ready";
  constructor(cause: unknown) {
    super("A prepared read-model value is unavailable", { cause });
  }
}
class ModelValueIntegrityFailure extends Error {}
const checksum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const STRING_HEADER = Buffer.from("record-model-string-v1\0", "ascii");
const validRef = (ref: ModelValueRef) => {
  if (!/^[a-f0-9]{64}$/.test(ref.sha256) || !Number.isSafeInteger(ref.byteLength) || ref.byteLength < 1)
    throw new ModelValueUnavailable(new Error("Invalid read-model value reference"));
};
const removeOptional = async (path: string) => {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
};
const syncDirectory = async (path: string) => {
  // Matches the existing private projection owner; Windows directory durability stays unqualified.
  if (process.platform === "win32") return;
  const file = await open(path, "r");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
};

/** Private current-value bytes, with a trusted owner-bound root; not an asset or native envelope. */
export class ModelValueIO {
  private readonly published = new Set<string>();
  readonly root: string;
  constructor(root: string) {
    if (!isAbsolute(root)) throw new Error("Read-model values need an explicit absolute owned root");
    this.root = resolve(root);
  }

  private path(ref: ModelValueRef) {
    validRef(ref);
    return join(this.root, ref.sha256.slice(0, 2), `${ref.sha256}.value`);
  }

  snapshot(value: Json) {
    const bytes =
      typeof value === "string"
        ? Buffer.concat([STRING_HEADER, Buffer.from(value, "utf16le")])
        : Buffer.from(canonicalJson({ format: "record-model-value-v1", value }), "utf8");
    return { ref: Object.freeze({ sha256: checksum(bytes), byteLength: bytes.byteLength }), bytes };
  }

  read(ref: ModelValueRef): Json {
    return this.readPath(ref, this.path(ref));
  }

  private readPath(ref: ModelValueRef, path: string): Json {
    let fd: number | undefined;
    try {
      fd = openSync(path, "r");
      const before = fstatSync(fd);
      if (!before.isFile() || before.size !== ref.byteLength)
        throw new ModelValueIntegrityFailure("Read-model value length mismatch");
      const bytes = readFileSync(fd);
      const after = fstatSync(fd);
      if (before.ino !== after.ino || after.size !== ref.byteLength || checksum(bytes) !== ref.sha256)
        throw new ModelValueIntegrityFailure("Read-model value checksum mismatch");
      if (bytes.subarray(0, STRING_HEADER.length).equals(STRING_HEADER)) {
        if ((bytes.length - STRING_HEADER.length) % 2) throw new ModelValueIntegrityFailure("Invalid string units");
        return bytes.subarray(STRING_HEADER.length).toString("utf16le");
      }
      const decoded = jsonSchema.parse(JSON.parse(bytes.toString("utf8")));
      if (!decoded || Array.isArray(decoded) || typeof decoded !== "object") throw new Error("Invalid value file");
      if (decoded.format !== "record-model-value-v1" || !Object.hasOwn(decoded, "value"))
        throw new Error("Invalid value file format");
      return decoded.value as Json;
    } catch (error) {
      if (error instanceof ModelValueUnavailable) throw error;
      throw new ModelValueUnavailable(error);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  readPreparation(ref: ModelValueRef, operation: string) {
    try {
      return this.readPath(ref, this.temporary(ref, operation));
    } catch (error) {
      if (!(error instanceof ModelValueUnavailable)) throw error;
      const code = (error.cause as NodeJS.ErrnoException)?.code;
      if (code && code !== "ENOENT") throw error;
      return undefined;
    }
  }

  private repair(ref: ModelValueRef, temporary: string, signal: AbortSignal) {
    const target = this.path(ref);
    const before = lstatSync(target);
    try {
      this.read(ref);
      return;
    } catch (error) {
      if (!(error instanceof ModelValueUnavailable) || !(error.cause instanceof ModelValueIntegrityFailure))
        throw error;
      const current = lstatSync(target);
      if (
        !before.isFile() ||
        !current.isFile() ||
        before.dev !== current.dev ||
        before.ino !== current.ino ||
        before.size !== current.size ||
        before.mtimeMs !== current.mtimeMs
      )
        throw error;
      signal.throwIfAborted();
      // Only a verified damaged file in this derived-cache purpose is replaced. No await splits the inode fence.
      unlinkSync(target);
      try {
        linkSync(temporary, target);
      } catch (conflict) {
        if ((conflict as NodeJS.ErrnoException).code !== "EEXIST") throw conflict;
        this.read(ref);
      }
    }
  }

  // Only reuse a publication this owner has already flushed. Hold the lease
  // across verification so a sweep cannot retire the bytes before SQL adopts them.
  private reusable(ref: ModelValueRef) {
    if (!this.published.has(ref.sha256)) return false;
    try {
      this.read(ref);
      return true;
    } catch (error) {
      if (!(error instanceof ModelValueUnavailable)) throw error;
      this.published.delete(ref.sha256);
      return false;
    }
  }

  async publish(
    ref: ModelValueRef,
    bytes: Uint8Array,
    operation: string,
    signal: AbortSignal,
    beforeWrite?: () => void,
  ) {
    signal.throwIfAborted();
    if (bytes.byteLength !== ref.byteLength || checksum(bytes) !== ref.sha256)
      throw new Error("Read-model value publication mismatch");
    const target = this.path(ref);
    if (this.reusable(ref)) return;
    beforeWrite?.();
    const folder = dirname(target);
    const created = await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = this.temporary(ref, operation);
    try {
      const file = await open(temporary, "wx", 0o600);
      try {
        signal.throwIfAborted();
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      signal.throwIfAborted();
      try {
        await link(temporary, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        this.repair(ref, temporary, signal);
      }
      await syncDirectory(folder);
      if (created) {
        const stop = dirname(created);
        for (let parent = dirname(folder); ; parent = dirname(parent)) {
          await syncDirectory(parent);
          if (parent === stop) break;
        }
      }
      signal.throwIfAborted();
      if (this.published.size >= 4096) this.published.delete(this.published.values().next().value!);
      this.published.add(ref.sha256);
    } finally {
      await removeOptional(temporary);
    }
  }

  private temporary(ref: ModelValueRef, operation: string) {
    if (!/^[a-f0-9-]{36}$/.test(operation)) throw new Error("Invalid read-model preparation identity");
    return join(dirname(this.path(ref)), `.prepare-${ref.sha256}-${operation}.tmp`);
  }

  async remove(ref: ModelValueRef) {
    const target = this.path(ref);
    this.published.delete(ref.sha256);
    await removeOptional(target);
    try {
      await syncDirectory(dirname(target));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  removePreparation(ref: ModelValueRef, operation: string) {
    return removeOptional(this.temporary(ref, operation));
  }

  operationId() {
    return randomUUID();
  }
}
