import { lstat, mkdir, rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const components = (root: string, directory: string) => {
  const base = resolve(root);
  const local = relative(base, directory);
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local))
    throw new Error("Asset cleanup path is outside host storage.");
  return local.split(sep).filter(Boolean);
};

export const hasOwnedDirectory = async (root: string, directory: string) => {
  let cursor = resolve(root);
  for (const component of components(root, directory)) {
    cursor = join(cursor, component);
    const stats = await lstat(cursor).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    });
    if (!stats) return false;
    if (!stats.isDirectory()) throw new Error("Asset cleanup requires ordinary host-owned directories.");
  }
  return true;
};

export const ownedDirectory = async (root: string, folder: string, create = false) => {
  let cursor = resolve(root);
  for (const part of components(root, folder)) {
    cursor = join(cursor, part);
    if (create)
      await mkdir(cursor, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
    if (!(await lstat(cursor)).isDirectory()) throw new Error("Invalid import storage directory");
  }
};

export const removeOwnedDirectory = async (root: string, directory: string) => {
  if (resolve(root) === resolve(directory)) throw new Error("Cannot remove the storage root");
  if (await hasOwnedDirectory(root, directory)) await rm(directory, { recursive: true, force: true });
};
