import { mkdir, open, opendir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  checkpointAddress,
  decodeProjectionCheckpoint,
  type encodeProjectionCheckpoint,
  ProjectionRecoveryError,
  projectionDigest,
  type RecordProjectionAddress,
  recordProjectionId,
} from "./projection-checkpoint";

const flushDirectory = async (path: string) => {
  // ADR 0104: directory fsync on Windows remains unqualified; process recovery still replays.
  if (process.platform === "win32") return;
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};

export const createProjectionFiles = (storageRoot: string) => {
  const root = resolve(storageRoot, "record-projections");
  const projectPath = (projectId: string) => join(root, projectionDigest(projectId));
  const copyPath = (address: RecordProjectionAddress) =>
    join(projectPath(address.owner.projectId), recordProjectionId(address));
  const readBytes = async (projectId: string, itemId: string, sha256: string) => {
    if (!/^[a-f0-9]{64}$/.test(itemId) || !/^[a-f0-9]{64}$/.test(sha256))
      throw new ProjectionRecoveryError("Invalid projection checkpoint identity");
    try {
      return await readFile(join(projectPath(projectId), itemId, `${sha256}.checkpoint`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw new ProjectionRecoveryError("Projection checkpoint is missing; its metadata is preserved for recovery");
      throw error;
    }
  };
  return {
    async write(address: RecordProjectionAddress, checkpoint: ReturnType<typeof encodeProjectionCheckpoint>) {
      const directory = copyPath(address);
      const created = await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = join(directory, `.${crypto.randomUUID()}.tmp`);
      try {
        const file = await open(temporary, "wx", 0o600);
        try {
          await file.writeFile(checkpoint.bytes);
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temporary, join(directory, `${checkpoint.sha256}.checkpoint`));
        await flushDirectory(directory);
        if (created) {
          const stop = dirname(created);
          for (let parent = dirname(directory); ; parent = dirname(parent)) {
            await flushDirectory(parent);
            if (parent === stop) break;
          }
        }
      } finally {
        await rm(temporary, { force: true });
      }
    },
    async read(address: RecordProjectionAddress, sha256: string) {
      const bytes = await readBytes(address.owner.projectId, recordProjectionId(address), sha256);
      return decodeProjectionCheckpoint(bytes, sha256, address);
    },
    async address(projectId: string, itemId: string, sha256: string) {
      const bytes = await readBytes(projectId, itemId, sha256);
      if (projectionDigest(bytes) !== sha256)
        throw new ProjectionRecoveryError("Projection checkpoint checksum mismatch");
      const address = checkpointAddress(bytes);
      if (address.owner.projectId !== projectId || recordProjectionId(address) !== itemId)
        throw new ProjectionRecoveryError("Projection checkpoint belongs to another projection");
      return address;
    },
    async prune(address: RecordProjectionAddress, retained: string[]) {
      const directory = copyPath(address);
      const keep = new Set(retained.map((hash) => `${hash}.checkpoint`));
      for await (const entry of await opendir(directory))
        if (entry.isFile() && !keep.has(entry.name)) await rm(join(directory, entry.name));
    },
    async *copies(projectId: string) {
      let directory: Awaited<ReturnType<typeof opendir>>;
      try {
        directory = await opendir(projectPath(projectId));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      for await (const entry of directory)
        if (entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name)) yield entry.name;
    },
    removeCopy: (projectId: string, itemId: string) =>
      rm(join(projectPath(projectId), itemId), { recursive: true, force: true }),
    removeProject: (projectId: string) => rm(projectPath(projectId), { recursive: true, force: true }),
  };
};
