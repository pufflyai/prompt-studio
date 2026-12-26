import type { Database } from "bun:sqlite";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const flush = (path: string) => {
  if (process.platform === "win32") return;
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};

const saveInbox = (db: Database, fd: number, priorSize?: number) => {
  // Verify a previously completed export after an interrupted migration. Never overwrite another archive.
  let length = 0;
  for (const row of db.query("SELECT * FROM notifications ORDER BY id").iterate()) {
    const line = Buffer.from(`${JSON.stringify(row)}\n`);
    length += line.length;
    if (priorSize !== undefined) {
      const saved = Buffer.alloc(line.length);
      if (readSync(fd, saved) !== line.length || !saved.equals(line)) throw new Error("SQLite inbox archive changed");
    } else writeFileSync(fd, line);
  }
  if (priorSize !== undefined && length !== priorSize) throw new Error("SQLite inbox archive changed");
  if (priorSize === undefined) fsyncSync(fd);
};

const archive = (db: Database, path: string) => {
  if (!db.query("SELECT 1 FROM notifications LIMIT 1").get()) return;
  const folder = `${path}-migration-exports`;
  if (!lstatSync(folder, { throwIfNoEntry: false })) {
    mkdirSync(folder, { mode: 0o700 });
    flush(dirname(folder));
  }
  if (!lstatSync(folder).isDirectory()) throw new Error("Invalid SQLite inbox archive directory");
  const file = join(folder, "notifications.jsonl");
  const prior = lstatSync(file, { throwIfNoEntry: false });
  if (prior && (!prior.isFile() || prior.nlink !== 1)) throw new Error("Invalid SQLite inbox archive");
  const temporary = `${file}.${crypto.randomUUID()}`;
  const fd = prior ? openSync(file, "r") : openSync(temporary, "wx", 0o600);
  try {
    try {
      saveInbox(db, fd, prior?.size);
    } finally {
      closeSync(fd);
    }
    if (!prior) renameSync(temporary, file);
    flush(folder);
  } finally {
    rmSync(temporary, { force: true });
  }
};

// Only earlier SQLite pilot homes have a live inbox. Do this before Drizzle removes it.
export const prepareInboxRetirement = (db: Database, path: string) => {
  if (!db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='notifications'").get()) return;
  archive(db, path);
  db.transaction(() => {
    db.exec(`
      DELETE FROM device_preferences WHERE extension_id = '' AND (
        (scope = 'global' AND scope_id = 'global' AND key IN ('notifications_enabled','machine_tokens_enabled','max_concurrent_sessions'))
        OR (scope = 'project' AND key LIKE 'automation-token-owner:%')
      );
      UPDATE workspaces SET provider_id='pstdio.worktree' WHERE provider_id='pstdio.git-workspaces.workspace-type.git';
      INSERT OR REPLACE INTO meta(key,value)
        SELECT 'upgrade.dismissed','true' FROM meta JOIN notifications
          ON notifications.id=json_extract(meta.value,'$.id') AND notifications.project_id=json_extract(meta.value,'$.projectId')
        WHERE meta.key='upgrade.rollbackNotice' AND notifications.status='dismissed';
      DELETE FROM meta WHERE key='upgrade.rollbackNotice';
    `);
  })();
};
