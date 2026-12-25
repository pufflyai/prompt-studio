import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { historicalStoragePath } from "pst-api-contracts/extension-host";
import type { ArtifactMount } from "pst-api-contracts/extension-kernel";
import { normalizeMountRelativePath } from "pst-extensions";
import { prepareNativeFileWrite } from "../native-documents/file-write-context";
import { serializeFiles } from "./file-state";
import {
  assertStorageVersion,
  commitStorageVersion,
  isObservingStorage,
  observeStorageVersion,
} from "./storage-observation";

// Scope the editor's projection to the copy and exact bytes it checkpointed.
// A rebind or an incorrect save handler must fail before touching another file.
interface Projection {
  key: string;
  hash: string;
  beforeWrite?: (revision: string) => Promise<void>;
}
const projection = new AsyncLocalStorage<Projection>();
export const withWorkspaceProjection = <T>(expected: Projection, run: () => Promise<T>) =>
  projection.run(expected, run);
const bytesRevision = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const workspaceFileObservationKey = (root: string, path: string) =>
  JSON.stringify(["workspace-file", resolve(root), historicalStoragePath(normalizeMountRelativePath(path))]);
export const observeWorkspaceFileBytes = (root: string, path: string, bytes: Uint8Array) => {
  if (isObservingStorage()) observeStorageVersion(workspaceFileObservationKey(root, path), bytesRevision(bytes));
};
const absentRevision = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT" || code === "ENOTDIR") return "missing";
  if (code === "EISDIR") return "directory";
};
const fileRevision = async (mount: ArtifactMount, path: string) => {
  try {
    return bytesRevision(await mount.readBytes(path));
  } catch (error) {
    const revision = absentRevision(error);
    if (revision) return revision;
    throw error;
  }
};

/** The native loader and saver observe the same bytes even when the source is a workspace file. */
export const createObservedFileMount = (root: string, mount: ArtifactMount): ArtifactMount => {
  const keyFor = (path: string) => workspaceFileObservationKey(root, path);
  const readBytes = async (path: string) => {
    try {
      const bytes = await mount.readBytes(path);
      if (isObservingStorage()) observeStorageVersion(keyFor(path), bytesRevision(bytes));
      return bytes;
    } catch (error) {
      const revision = absentRevision(error);
      if (revision && isObservingStorage()) observeStorageVersion(keyFor(path), revision);
      throw error;
    }
  };
  const checkWrite = async (expected: Projection | undefined, path: string, key: string) => {
    if (expected?.beforeWrite) {
      if (!isObservingStorage()) throw new Error("Missing file version for workspace projection");
      await expected.beforeWrite(await fileRevision(mount, path));
    }
    if (isObservingStorage()) assertStorageVersion(key, await fileRevision(mount, path));
  };
  const write = <T>(path: string, action: () => Promise<T>, revision: () => string, bytes?: Uint8Array) => {
    const key = keyFor(path);
    const expected = projection.getStore();
    if (expected && (expected.key !== key || !bytes || bytesRevision(bytes) !== expected.hash))
      throw new Error("The workspace write does not match the declared text source");
    return serializeFiles(key, async () => {
      await checkWrite(expected, path, key);
      const confirm = bytes ? await prepareNativeFileWrite(key, bytes) : undefined;
      if (confirm && isObservingStorage()) {
        try {
          assertStorageVersion(key, await fileRevision(mount, path));
        } catch (error) {
          await confirm.cancel();
          throw error;
        }
      }
      const value = await action();
      await confirm?.written();
      if (isObservingStorage()) commitStorageVersion(key, revision());
      return value;
    });
  };
  return {
    ...mount,
    exists: async (path) => {
      const found = await mount.exists(path);
      if (isObservingStorage())
        observeStorageVersion(keyFor(path), found ? await fileRevision(mount, path) : "missing");
      return found;
    },
    readBytes,
    readText: (path) =>
      isObservingStorage()
        ? readBytes(path).then((bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes))
        : mount.readText(path),
    writeText: (path, value) =>
      write(
        path,
        () => mount.writeText(path, value),
        () => bytesRevision(new TextEncoder().encode(value)),
        new TextEncoder().encode(value),
      ),
    updateText: (path, value) =>
      write(
        path,
        () => mount.updateText(path, value),
        () => bytesRevision(new TextEncoder().encode(value)),
        new TextEncoder().encode(value),
      ),
    writeBytes: (path, value) => {
      const bytes = new Uint8Array(value);
      return write(
        path,
        () => mount.writeBytes(path, bytes),
        () => bytesRevision(bytes),
        bytes,
      );
    },
    delete: (path) =>
      write(
        path,
        () => mount.delete(path),
        () => "missing",
      ),
  };
};
