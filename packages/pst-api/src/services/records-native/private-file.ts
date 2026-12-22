import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { syncNativeDirectory } from "pstdio-records";

/** Private native inventory/fallback writer; secret bytes never use graph/evidence storage. */
export const writeNativePrivateFile = async (path: string, bytes: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const target = resolve(path);
  const directory = dirname(target);
  const created = await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${target}.${crypto.randomUUID()}.tmp`;
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      signal?.throwIfAborted();
      await file.writeFile(bytes, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    signal?.throwIfAborted();
    await rename(temporary, target);
    await chmod(target, 0o600);
    await syncNativeDirectory(directory);
    if (created) {
      const stop = dirname(created);
      for (let parent = dirname(directory); ; parent = dirname(parent)) {
        await syncNativeDirectory(parent);
        if (parent === stop) break;
      }
    }
    signal?.throwIfAborted();
  } finally {
    await rm(temporary, { force: true });
  }
};
