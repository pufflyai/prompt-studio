import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { open, rm } from "node:fs/promises";
import path from "node:path";
import { ensureProjectStorageRoot, projectStorageRoot, resolveFileStoragePath } from "../storage/paths";
import { readableFileDirectory } from "../storage/readable-file";
import { removeOwnedDirectory } from "./asset-directories";
import { createFileRemovals } from "./file-removals";

const readableLinks = (storagePath: string, file: fs.Stats) => {
  const directory = readableFileDirectory(storagePath);
  if (file.nlink <= 1 || !fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs
    .readdirSync(directory)
    .map((name) => path.join(directory, name))
    .filter((entry) => {
      const link = fs.lstatSync(entry, { throwIfNoEntry: false });
      return link?.dev === file.dev && link.ino === file.ino;
    });
};

export const createFilesStorageService = (storageRoot: string) => {
  const removals = new Map<string, ReturnType<typeof createFileRemovals>>();
  const fileRemovals = (authority: string) => {
    let value = removals.get(authority);
    if (!value) {
      value = createFileRemovals(storageRoot, authority);
      removals.set(authority, value);
    }
    return value;
  };
  const writeFileAtPath = (storagePath: string, data: Buffer, replace = false) => {
    fs.mkdirSync(path.dirname(storagePath), { recursive: true });
    // A migrated transcript may still expose this inode as immutable asset ranges.
    // Replace the directory entry so later edits cannot change published bytes.
    const file = fs.lstatSync(storagePath, { throwIfNoEntry: false });
    if (file && !file.isFile()) throw new Error("Invalid file path");
    const readable = file ? readableLinks(storagePath, file) : [];
    if (!replace && (!file || file.nlink === 1 + readable.length)) {
      fs.writeFileSync(storagePath, data);
      return;
    }
    const temporary = path.join(path.dirname(storagePath), randomUUID());
    try {
      fs.writeFileSync(temporary, data, { flag: "wx", mode: 0o600, flush: true });
      fs.renameSync(temporary, storagePath);
      for (const alias of readable) {
        fs.linkSync(storagePath, temporary);
        fs.renameSync(temporary, alias);
      }
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  };
  const writeFile = (projectId: string, fileId: string, data: Buffer) => {
    ensureProjectStorageRoot(storageRoot, projectId);
    const storagePath = resolveFileStoragePath(storageRoot, projectId, fileId);
    writeFileAtPath(storagePath, data);
    return storagePath;
  };

  const deleteFile = (storagePath: string) => {
    fs.rmSync(readableFileDirectory(storagePath), { recursive: true, force: true });
    if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath);
  };

  const computeHash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

  const writeStream = async (
    projectId: string,
    fileId: string,
    data: ReadableStream<Uint8Array>,
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();
    ensureProjectStorageRoot(storageRoot, projectId);
    const storagePath = resolveFileStoragePath(storageRoot, projectId, fileId);
    const handle = await open(storagePath, "wx");
    const reader = data.getReader();
    const hash = createHash("sha256");
    let byteLength = 0;
    const abort = () => {
      void reader.cancel(signal?.reason).catch(() => undefined);
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      try {
        while (true) {
          signal?.throwIfAborted();
          const chunk = await reader.read();
          signal?.throwIfAborted();
          if (chunk.done) break;
          await handle.writeFile(chunk.value);
          hash.update(chunk.value);
          byteLength += chunk.value.byteLength;
        }
        await handle.sync();
        return { storagePath, hash: hash.digest("hex"), byteLength };
      } finally {
        signal?.removeEventListener("abort", abort);
        reader.releaseLock();
        await handle.close();
      }
    } catch (error) {
      await rm(storagePath, { force: true });
      throw error;
    }
  };

  const discardUpload = (projectId: string, fileId: string) =>
    deleteFile(resolveFileStoragePath(storageRoot, projectId, fileId));
  return {
    fileRemovals,
    writeFile,
    writeFileAtPath,
    writeStream,
    deleteFile,
    computeHash,
    discardUpload,
    removeProject: (id: string) => removeOwnedDirectory(storageRoot, projectStorageRoot(storageRoot, id)),
  };
};
