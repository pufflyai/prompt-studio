import { closeSync, fstatSync, openSync, readFileSync } from "node:fs";
import { link, mkdir, open, readdir, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { nativeHash } from "./binding";
import { assertEvidenceRef } from "./evidence-codec";
import {
  type NativeEvidenceEntry,
  type NativeEvidenceIO,
  type NativeEvidenceRef,
  NativeEvidenceUnavailable,
} from "./evidence-types";

const digest = /^[a-f0-9]{64}$/;
export const syncNativeDirectory = async (path: string) => {
  // Matches the existing projection owner: Windows directory crash durability remains unqualified.
  if (process.platform === "win32") return;
  const file = await open(path, "r");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
};
const syncCreatedChain = async (directory: string, created: string | undefined) => {
  await syncNativeDirectory(directory);
  if (!created) return;
  const stop = dirname(created);
  for (let parent = dirname(directory); ; parent = dirname(parent)) {
    await syncNativeDirectory(parent);
    if (parent === stop) return;
  }
};
const unlinkOptional = async (path: string) => {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
};

/** Private native evidence bytes, separate from assets, physical projections and user originals. */
export const createNativeEvidenceIO = (storageRoot: string): NativeEvidenceIO => {
  const root = resolve(storageRoot, "records-native-evidence");
  const directory = (scope: string) => {
    if (!digest.test(scope)) throw new NativeEvidenceUnavailable(new Error("Invalid native evidence scope"));
    return join(root, scope);
  };
  const path = (ref: NativeEvidenceRef) => {
    assertEvidenceRef(ref);
    return join(directory(ref.scope), `${ref.sha256}.checkpoint`);
  };
  const read = (ref: NativeEvidenceRef) => {
    let fd: number | undefined;
    try {
      fd = openSync(path(ref), "r");
      const before = fstatSync(fd);
      if (!before.isFile() || before.size !== ref.byteLength) throw new Error("Native evidence length/type mismatch");
      const bytes = readFileSync(fd);
      const after = fstatSync(fd);
      if (before.ino !== after.ino || after.size !== ref.byteLength || nativeHash(bytes) !== ref.sha256)
        throw new Error("Native evidence changed while reading");
      return bytes;
    } catch (error) {
      if (error instanceof NativeEvidenceUnavailable) throw error;
      throw new NativeEvidenceUnavailable(error);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
  return {
    read,
    async publish(ref, bytes, signal) {
      signal.throwIfAborted();
      const target = path(ref);
      const folder = dirname(target);
      const created = await mkdir(folder, { recursive: true, mode: 0o700 });
      const temporary = join(folder, `.native-${ref.sha256}-${crypto.randomUUID()}.tmp`);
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
          read(ref);
        }
        await syncCreatedChain(folder, created);
        signal.throwIfAborted();
      } finally {
        await unlinkOptional(temporary);
      }
    },
    async entries(scope) {
      let names: string[];
      try {
        names = await readdir(directory(scope));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      const result: NativeEvidenceEntry[] = [];
      for (const name of names) {
        const final = /^([a-f0-9]{64})\.checkpoint$/.exec(name);
        const temporary = /^\.native-([a-f0-9]{64})-[0-9a-f-]{36}\.tmp$/.exec(name);
        const found = final ?? temporary;
        if (found) result.push({ scope, sha256: found[1]!, name, temporary: !!temporary });
      }
      return result;
    },
    async remove(entry) {
      if (
        entry.name !== `${entry.sha256}.checkpoint` &&
        !new RegExp(`^\\.native-${entry.sha256}-[0-9a-f-]{36}\\.tmp$`).test(entry.name)
      )
        throw new Error("Invalid native cleanup identity");
      if (!digest.test(entry.sha256)) throw new Error("Invalid native cleanup checksum");
      const folder = directory(entry.scope);
      try {
        await unlink(join(folder, entry.name));
        await syncNativeDirectory(folder);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    },
  };
};
