import {
  appendFileSync,
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname } from "node:path";
import { withFileMutationLock, withFileMutationLockAsync } from "pstdio-paths";

const limit = 10_000_000;
export const logFiles = (path: string) => {
  const extension = extname(path);
  const base = path.slice(0, path.length - extension.length);
  return [path, ...[1, 2, 3, 4].map((n) => `${base}.${n}${extension}`)];
};

const readBackwards = (path: string, bytes: number, lines = Infinity) => {
  const fd = openSync(path, "r");
  try {
    const end = fstatSync(fd).size;
    let position = end;
    let remaining = lines;
    const chunks: Buffer[] = [];
    while (position > 0 && remaining > 0 && end - position < bytes) {
      const length = Math.min(position, 64 * 1024, bytes - end + position);
      position -= length;
      const buffer = Buffer.alloc(length);
      const chunk = buffer.subarray(0, readSync(fd, buffer, 0, length, position));
      chunks.push(chunk);
      for (let i = chunk.length - 1; i >= 0; i--) {
        if (chunk[i] === 10 && position + i !== end - 1 && --remaining === 0) break;
      }
    }
    return { bytes: Buffer.concat(chunks.reverse()), partial: position > 0 };
  } finally {
    closeSync(fd);
  }
};

export const readLogTail = (path: string, lines: number) => {
  const result: string[][] = [];
  let remaining = Math.max(1, Math.floor(lines));
  for (const file of logFiles(path)) {
    if (!existsSync(file)) continue;
    const { bytes } = readBackwards(file, limit * 5, remaining);
    const text = bytes.toString("utf8").replace(/\r?\n$/, "");
    if (!text) continue;
    const selected = text.split(/\r?\n/).slice(-remaining);
    result.unshift(selected);
    remaining -= selected.length;
    if (remaining <= 0) break;
  }
  return result.flat().join("\n");
};

const rotate = (path: string, size: number, reserve: number) => {
  const files = logFiles(path);
  if (size <= limit) {
    for (let i = files.length - 1; i > 0; i--) {
      const previous = files[i - 1]!;
      if (existsSync(previous)) renameSync(previous, files[i]!);
    }
    return;
  }
  // A pre-rotation log can be much larger than the retention window. Keep whole records, newest first.
  const { bytes, partial } = readBackwards(path, limit * files.length);
  let end = bytes.length;
  const first = partial ? bytes.indexOf(10) + 1 : 0;
  for (const file of files) {
    let start = Math.max(first, end - limit + (file === path ? reserve : 0));
    if (start > first && bytes[start - 1] !== 10) {
      const boundary = bytes.indexOf(10, start);
      start = boundary < 0 ? end : Math.min(boundary + 1, end);
    }
    if (start >= end && file !== path) break;
    writeFileSync(file, bytes.subarray(start, end), { mode: 0o600 });
    chmodSync(file, 0o600);
    end = start;
  }
};

const append = (path: string, line: string) => {
  // Reopen for each append so a second CLI or the sidecar never holds an old generation open.
  const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
  if (Buffer.byteLength(line) > limit)
    line = `${JSON.stringify({ event: "log.oversize", level: 50, msg: "Log entry exceeded the file size limit" })}\n`;
  if (size + Buffer.byteLength(line) > limit) rotate(path, size, Buffer.byteLength(line));
  appendFileSync(path, line, { mode: 0o600 });
};
const reportWriteFailure = () => {
  // Disk-full or permission errors must not turn a recoverable failure into a crash.
  process.stderr.write("Unable to append to the runtime log.\n");
};

const pending = new Set<Promise<unknown>>();

// Drain the writes admitted before shutdown. Each claim retains its original deadline.
export const drainLogWrites = async () => {
  await Promise.all([...pending]);
};

export const rotatingDestination = (path: string, sync: boolean) => ({
  write(line: string) {
    const write = () => {
      append(path, line);
      return undefined;
    };
    // Hosts must process worker exits to reclaim a terminated writer's lock.
    // The async lock still appends inline when uncontended.
    if (!sync) {
      const operation = withFileMutationLockAsync(path, write).catch(reportWriteFailure);
      pending.add(operation);
      void operation.finally(() => pending.delete(operation));
      return;
    }
    // A CLI command may exit immediately after its final diagnostic.
    try {
      withFileMutationLock(path, write);
    } catch {
      reportWriteFailure();
    }
  },
});
