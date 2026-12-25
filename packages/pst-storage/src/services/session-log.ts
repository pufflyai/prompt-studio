import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { projectStorageRoot } from "../storage/paths";

const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
interface Range {
  start: number;
  end: number;
  hash: string;
}
const regular = (fd: number) => {
  const file = fstatSync(fd);
  if (!file.isFile() || file.nlink !== 1) throw new Error("Session log requires an ordinary private file");
  return file.size;
};
const syncParent = (path: string) => {
  if (process.platform === "win32") return;
  const fd = openSync(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
// SQLite owns the committed length. An interrupted or rolled-back write can
// leave an invisible tail, which is discarded on the next append.
export const createSessionLogStorage = (storageRoot: string) => {
  const root = resolve(storageRoot);
  const file = (project: string, id: string, create = false) => {
    const projectRoot = projectStorageRoot(root, project);
    const folder = join(projectRoot, "session-events");
    for (const path of [join(root, "files"), projectRoot, folder]) {
      let info = lstatSync(path, { throwIfNoEntry: false });
      if (!info && create) {
        mkdirSync(path, { mode: 0o700 });
        syncParent(path);
        info = lstatSync(path);
      }
      if (!info) return;
      if (!info.isDirectory()) throw new Error("Invalid session log directory");
    }
    return join(folder, `${digest(id)}.jsonl`);
  };
  return {
    append(project: string, id: string, offset: number, line: string) {
      mkdirSync(root, { recursive: true, mode: 0o700 });
      const path = file(project, id, true)!;
      const bytes = Buffer.from(`${line}\n`);
      const fd = openSync(
        path,
        constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        0o600,
      );
      try {
        const size = regular(fd);
        if (size < offset) throw new Error("Truncated session log");
        if (size > offset) ftruncateSync(fd, offset);
        let written = 0;
        while (written < bytes.length) {
          const count = writeSync(fd, bytes, written, bytes.length - written, offset + written);
          if (!count) throw new Error("Incomplete session log write");
          written += count;
        }
        fsyncSync(fd);
        if (offset === 0) syncParent(path);
        return { start: offset, end: offset + written, hash: digest(bytes) };
      } finally {
        closeSync(fd);
      }
    },
    read(project: string, id: string, range: Range) {
      const path = file(project, id);
      if (!path) throw new Error("Missing session log");
      const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (regular(fd) < range.end) throw new Error("Truncated session log");
        const bytes = Buffer.alloc(range.end - range.start);
        let read = 0;
        while (read < bytes.length) {
          const count = readSync(fd, bytes, read, bytes.length - read, range.start + read);
          if (!count) throw new Error("Truncated session log entry");
          read += count;
        }
        if (digest(bytes) !== range.hash) throw new Error("Session log integrity failure");
        return bytes.toString("utf8");
      } finally {
        closeSync(fd);
      }
    },
    remove(project: string, id: string) {
      const path = file(project, id);
      if (!path) return;
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info) return;
      if (!info.isFile()) throw new Error("Invalid session log");
      unlinkSync(path);
      syncParent(path);
    },
  };
};
