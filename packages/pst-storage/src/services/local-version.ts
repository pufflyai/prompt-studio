import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveFileStoragePath } from "../storage/paths";
import { ownedDirectory } from "./asset-directories";

type LocalFile = { project_id: string; id: string; storage_path: string; size_bytes: number; hash: string | null };
export const checkLocalFile = async (root: string, file: LocalFile) => {
  const path = resolveFileStoragePath(root, file.project_id, file.id);
  if (file.storage_path !== path) throw new Error("Invalid local extension file path");
  await ownedDirectory(root, dirname(path));
  const stats = await lstat(path);
  if (!stats.isFile() || stats.size !== file.size_bytes) throw new Error("Invalid local extension file");
  return path;
};

export const openLocalFile = async (root: string, file: LocalFile, signal?: AbortSignal) => {
  const path = await checkLocalFile(root, file);
  signal?.throwIfAborted();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== file.size_bytes) throw new Error("Invalid local extension file");
    signal?.throwIfAborted();
    const hash = createHash("sha256");
    const abort = () => void close().catch(() => {});
    const close = () => {
      signal?.removeEventListener("abort", abort);
      return handle.close();
    };
    signal?.addEventListener("abort", abort, { once: true });
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          signal?.throwIfAborted();
          const buffer = Buffer.alloc(64 * 1024);
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
          signal?.throwIfAborted();
          if (!bytesRead) {
            if (hash.digest("hex") !== file.hash) throw new Error("Extension file checksum mismatch");
            await close();
            controller.close();
            return;
          }
          const chunk = buffer.subarray(0, bytesRead);
          hash.update(chunk);
          controller.enqueue(chunk);
        } catch (error) {
          await close();
          throw error;
        }
      },
      cancel: close,
    });
  } catch (error) {
    await handle.close();
    throw error;
  }
};
