import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  type Dir,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  opendirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { recoveryOwner } from "./local-recovery";

const digest = (data: Uint8Array) => `${createHash("sha256").update(data).digest("hex")}.${data.byteLength}`;
const valid = /^[0-9a-f]{64}\.\d+$/;
const syncDirectory = (dir: string) => {
  if (process.platform === "win32") return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};

/** One directory per space under its exclusive writer lease. Publish immutable bytes before the SQL reference. */
export class DocumentFiles {
  private readonly root: string;
  private readonly memory?: Map<string, Uint8Array>;
  private sweep?: Dir;
  private writes = 0;
  private captures = 0;
  holdCollection() {
    this.captures++;
    return () => {
      this.captures--;
    };
  }
  constructor(
    path: string,
    private readonly db: Database,
  ) {
    this.root = `${path}.documents`;
    if (path === ":memory:") this.memory = new Map();
    else if (existsSync(this.root)) this.checkRoot();
  }

  private checkRoot() {
    if (!lstatSync(this.root).isDirectory()) throw new Error("Invalid document directory");
  }

  initialize() {
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS recovered_document ON staged(json_extract(expected,'$[0]')) WHERE owner='${recoveryOwner}';
      CREATE INDEX IF NOT EXISTS items_document ON items(texts) WHERE typeof(texts)='text';
      CREATE INDEX IF NOT EXISTS pending_document ON pending(json_extract(save,'$.documentFile')) WHERE json_extract(save,'$.documentFile') IS NOT NULL;
      CREATE INDEX IF NOT EXISTS outcomes_document ON outcomes(json_extract(detail,'$.save.documentFile')) WHERE json_extract(detail,'$.save.documentFile') IS NOT NULL;
    `);
  }

  private bytes(key: string) {
    if (!valid.test(key)) throw new Error("Invalid document reference");
    if (this.memory) return this.memory.get(key);
    this.checkRoot();
    const fd = openSync(join(this.root, key), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      return readFileSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  read(key: string) {
    const data = this.bytes(key);
    if (!data || digest(data) !== key) throw new Error("Stored document failed verification");
    return JSON.parse(new TextDecoder().decode(Bun.inflateSync(new Uint8Array(data))));
  }

  write(value: unknown) {
    const data = Bun.deflateSync(new TextEncoder().encode(JSON.stringify(value)), { level: 1 });
    const key = digest(data);
    this.writes++;
    if (this.memory) {
      this.memory.set(key, data);
      return key;
    }
    if (!existsSync(this.root)) {
      mkdirSync(this.root, { mode: 0o700 });
      syncDirectory(dirname(this.root));
    }
    this.checkRoot();
    const target = join(this.root, key);
    if (existsSync(target)) {
      if (digest(this.bytes(key)!) !== key) throw new Error("Stored document failed verification");
      return key;
    }
    const temp = join(this.root, "staging");
    // A process killed during a write can leave this private, unreferenced file behind.
    if (existsSync(temp)) unlinkSync(temp);
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, target);
    syncDirectory(this.root);
    return key;
  }

  private live(key: string) {
    return this.db
      .query(`SELECT 1 FROM items WHERE typeof(texts)='text' AND texts=?1
      UNION ALL SELECT 1 FROM staged WHERE owner='${recoveryOwner}' AND json_extract(expected,'$[0]')=?1
      UNION ALL SELECT 1 FROM pending WHERE json_extract(save,'$.documentFile')=?1
      UNION ALL SELECT 1 FROM outcomes WHERE json_extract(detail,'$.save.documentFile')=?1 LIMIT 1`)
      .get(key);
  }

  /** Reclaim rolled-back, replaced and evicted files only after COMMIT. Checkpoints also finish crash cleanup. */
  collect(all = false) {
    if (this.db.inTransaction) throw new Error("Cannot collect documents during a write");
    if (this.captures || (!all && this.writes < 32)) return;
    this.writes = 0;
    if (this.memory) {
      for (const key of this.memory.keys()) if (!this.live(key)) this.memory.delete(key);
      return;
    }
    this.sweepFiles(all);
  }

  private sweepFiles(all: boolean) {
    if (!existsSync(this.root)) return;
    this.checkRoot();
    if (all) this.close();
    this.sweep ??= opendirSync(this.root);
    for (let i = 0; all || i < 128; ++i) {
      const file = this.sweep.readSync();
      if (!file) {
        this.close();
        break;
      }
      if (file.isFile() && ((valid.test(file.name) && !this.live(file.name)) || file.name === "staging"))
        unlinkSync(join(this.root, file.name));
    }
  }

  maintain() {
    // Cleanup cannot turn a durable save into a refusal. A checkpoint retries and reports persistent errors.
    try {
      this.collect();
    } catch {
      this.writes = 32;
    }
  }

  close() {
    this.sweep?.closeSync();
    this.sweep = undefined;
  }
}
