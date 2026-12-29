import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { catalog, type Entry, imagePath, manifest } from "./reviews";

export const publish = async (
  storage: string,
  files: Map<string, string>,
  update: (target: string) => Promise<Entry[]>,
) => {
  const target = join(storage, manifest);
  await mkdir(dirname(target), { recursive: true });
  // Serialize replacement and cleanup so another import cannot lose an image.
  const lock = `${target}.import`;
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`Another import holds ${lock}. For interrupted imports, see recovery in the Dev README.`);
  }
  try {
    await writeFile(join(lock, "pid"), String(process.pid));
    const rows = await update(target);
    const keep = new Set(catalog(rows).flatMap((row) => row.images.map((item) => item.hash)));
    const temp = join(lock, "next");
    // Only publish complete files. Leave the old manifest readable until every new screenshot exists.
    for (const [hash, data] of files) {
      await writeFile(temp, data);
      await rename(temp, join(storage, imagePath(hash)));
    }
    await writeFile(temp, JSON.stringify(rows));
    await rename(temp, target);
    for (const name of await readdir(dirname(target))) {
      const hash = /^([a-f0-9]{64})\.txt$/.exec(name)?.[1];
      if (hash && !keep.has(hash)) await rm(join(storage, imagePath(hash)), { force: true });
    }
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
};
