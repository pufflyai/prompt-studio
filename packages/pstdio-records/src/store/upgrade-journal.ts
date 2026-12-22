import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import type { Save } from "../core/types";

// The app holds its home writer lock. All spaces share one append point and use
// immediate commits during the rollback window. No edit payload goes in SQLite.
const marker = "upgrade.lastAppend";
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
const regular = (path: string) => {
  const info = stat(path);
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error("Invalid rollback file");
  return info;
};
const flush = (dir: string) => {
  if (process.platform === "win32") return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
const assertSpace = (space: string) => {
  if (
    !/^[^/\\\0]+\/(?:project|local-unclaimed|private-[a-f0-9]{64})\.db$/.test(space) ||
    [".", ".."].includes(space.split("/")[0]!)
  )
    throw new Error("Invalid rollback space");
};

export const createUpgradeJournal = (home: string, active: () => boolean) => {
  const root = realpathSync(home);
  const dir = join(root, "upgrade");
  const records = join(root, "records");
  const log = join(dir, "since-upgrade.jsonl");
  const pending = join(dir, "since-upgrade.pending");
  const temporary = join(dir, "since-upgrade.tmp");
  if (!stat(dir)) {
    mkdirSync(dir, { mode: 0o700 });
    flush(root);
  }
  if (!stat(dir)?.isDirectory()) throw new Error("Invalid upgrade folder");
  const remove = (file: string) => {
    if (regular(file)) unlinkSync(file);
  };
  const clear = () => {
    remove(pending);
    remove(temporary);
    remove(log);
    flush(dir);
  };
  const discard = () => {
    unlinkSync(pending);
    flush(dir);
  };
  // An acknowledged save always has a flushed JSONL line. Until then the durable
  // pending file plus the transaction's receipt distinguish rollback from a torn append.
  const publish = (offset: number, line: Buffer) => {
    const size = regular(log)?.size ?? 0;
    if (size < offset || size > offset + line.length) throw new Error("Unexpected rollback log length");
    const fd = openSync(log, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
    try {
      const written = size - offset;
      if (written) {
        const prefix = Buffer.alloc(written);
        if (readSync(fd, prefix, 0, written, offset) !== written || !prefix.equals(line.subarray(0, written)))
          throw new Error("Rollback log does not match the committed edit");
      }
      if (written < line.length) writeFileSync(fd, line.subarray(written));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    flush(dir);
    discard();
  };
  const resume = () => {
    remove(temporary);
    if (!regular(pending)) return;
    const packet = readFileSync(pending);
    const bytes = packet.subarray(65);
    const receipt = digest(bytes);
    if (packet[64] !== 10 || packet.subarray(0, 64).toString() !== receipt)
      throw new Error("The pending rollback edit is damaged");
    const split = bytes.indexOf(10);
    const offset = Number(bytes.subarray(0, split).toString());
    const line = bytes.subarray(split + 1);
    if (split <= 0 || !Number.isSafeInteger(offset) || offset < 0 || line.at(-1) !== 10)
      throw new Error("Invalid pending rollback edit");
    const { space } = JSON.parse(line.toString());
    if (typeof space !== "string") throw new Error("Invalid pending rollback space");
    assertSpace(space);
    const file = join(records, ...space.split("/"));
    if (!regular(file) || realpathSync(file) !== file) throw new Error("Missing rollback space");
    const db = new Database(file, { readonly: true });
    let committed: boolean;
    try {
      committed = db.query("SELECT v FROM meta WHERE k=?").values(marker)[0]?.[0] === receipt;
    } finally {
      db.close();
    }
    if (committed) publish(offset, line);
    else discard();
  };
  let enabled = active();
  if (enabled) resume();
  else clear();
  const expire = () => {
    if (enabled && !active()) {
      clear();
      enabled = false;
    }
  };
  return {
    expire,
    get enabled() {
      return enabled;
    },
    prepare(db: Database, path: string, save: Save) {
      expire();
      if (!enabled) return;
      if (!db.inTransaction) throw new Error("Rollback preparation requires a records transaction");
      if (regular(pending)) throw new Error("Restart to finish the interrupted rollback log");
      const space = relative(records, path).split(sep).join("/");
      assertSpace(space);
      const offset = regular(log)?.size ?? 0;
      const line = Buffer.from(`${JSON.stringify({ space, save })}\n`);
      const bytes = Buffer.concat([Buffer.from(`${offset}\n`), line]);
      const receipt = digest(bytes);
      const fd = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(fd, `${receipt}\n`);
        writeFileSync(fd, bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(temporary, pending);
      flush(dir);
      db.run("INSERT OR REPLACE INTO meta(k,v) VALUES (?,?)", [marker, receipt]);
      return () => publish(offset, line);
    },
  };
};
