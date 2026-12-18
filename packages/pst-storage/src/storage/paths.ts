import fs from "node:fs";
import path from "node:path";
import { expandHomePath, resolvePstStoragePath } from "pst-paths";

export const resolveStorageRoot = (storagePath?: string) => {
  return expandHomePath(storagePath ?? process.env.PSTDIO_STORAGE_PATH ?? resolvePstStoragePath());
};

export const ensureStorageRoot = (storageRoot: string) => {
  fs.mkdirSync(storageRoot, { recursive: true });
};

export const ensureProjectStorageRoot = (storageRoot: string, projectId: string) => {
  fs.mkdirSync(projectStorageRoot(storageRoot, projectId), { recursive: true });
};

const segment = (value: string) => Buffer.from(value).toString("base64url");
export const projectStorageRoot = (storageRoot: string, projectId: string) =>
  path.join(storageRoot, "files", segment(projectId));

export const resolveFileStoragePath = (storageRoot: string, projectId: string, fileId: string) =>
  path.join(projectStorageRoot(storageRoot, projectId), segment(fileId));
