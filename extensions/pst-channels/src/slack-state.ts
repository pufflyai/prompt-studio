import { Database } from "bun:sqlite";
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Lock, Message, type QueueEntry, type StateAdapter } from "chat";

type CachedFile = { file: string; bytes: number };
type SavedQueueEntry = Omit<QueueEntry, "message"> & { message: ReturnType<Message["toJSON"]> };
const valueLimit = 1024 * 1024;
const stateLimit = 64 * valueLimit;
const valueFileName = /^[0-9a-f-]{36}\.json$/;

export class SlackState implements StateAdapter {
  private database?: Database;

  constructor(
    private readonly root: string,
    private readonly now = Date.now,
  ) {}

  async connect() {
    if (this.database) return;
    const valuesDir = join(this.root, "values");
    mkdirSync(valuesDir, { recursive: true, mode: 0o700 });
    if (!lstatSync(valuesDir).isDirectory()) throw new Error("Slack cache requires a local directory.");
    const dbPath = join(this.root, "state.sqlite");
    for (const path of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      const file = lstatSync(path, { throwIfNoEntry: false });
      if (file && !file.isFile()) throw new Error("Slack state requires local database files.");
    }
    const db = new Database(dbPath, { strict: true });
    try {
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS subscriptions (key TEXT PRIMARY KEY NOT NULL);
        CREATE TABLE IF NOT EXISTS locks (key TEXT PRIMARY KEY NOT NULL, token TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS cache (
          namespace TEXT NOT NULL,
          key TEXT NOT NULL,
          file TEXT NOT NULL UNIQUE,
          bytes INTEGER NOT NULL,
          expires INTEGER,
          PRIMARY KEY (namespace, key)
        );
        CREATE INDEX IF NOT EXISTS cache_expiry ON cache(expires);
      `);
      db.transaction(() => {
        db.query("DELETE FROM cache WHERE expires <= ?").run(this.now());
        const retained = new Set(
          db
            .query<{ file: string }, []>("SELECT file FROM cache")
            .all()
            .map(({ file }) => file),
        );
        for (const file of readdirSync(join(this.root, "values"))) {
          if (valueFileName.test(file) && !retained.has(file)) this.deleteFile(file);
        }
      }).immediate();
      this.database = db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  async disconnect() {
    this.database?.close();
    this.database = undefined;
  }

  private get db() {
    if (!this.database) throw new Error("Slack state is disconnected.");
    return this.database;
  }

  async subscribe(key: string) {
    this.db.query("INSERT OR IGNORE INTO subscriptions VALUES (?)").run(key);
  }

  async unsubscribe(key: string) {
    this.db.query("DELETE FROM subscriptions WHERE key = ?").run(key);
  }

  async isSubscribed(key: string) {
    return this.db.query("SELECT 1 FROM subscriptions WHERE key = ?").get(key) !== null;
  }

  async acquireLock(threadId: string, ttlMs: number): Promise<Lock | null> {
    const now = this.now();
    const lock = { threadId, expiresAt: now + ttlMs, token: crypto.randomUUID() };
    const result = this.db
      .query(`
        INSERT INTO locks VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET token = excluded.token, expires = excluded.expires WHERE expires <= ?
      `)
      .run(threadId, lock.token, lock.expiresAt, now);
    return result.changes ? lock : null;
  }

  async releaseLock(lock: Lock) {
    this.db.query("DELETE FROM locks WHERE key = ? AND token = ?").run(lock.threadId, lock.token);
  }

  async forceReleaseLock(threadId: string) {
    this.db.query("DELETE FROM locks WHERE key = ?").run(threadId);
  }

  async extendLock(lock: Lock, ttlMs: number) {
    const now = this.now();
    return !!this.db
      .query("UPDATE locks SET expires = ? WHERE key = ? AND token = ? AND expires > ?")
      .run(now + ttlMs, lock.threadId, lock.token, now).changes;
  }

  private cached(namespace: "value" | "queue", key: string, now: number) {
    return this.db
      .query<CachedFile, [string, string, number]>(
        "SELECT file, bytes FROM cache WHERE namespace = ? AND key = ? AND (expires IS NULL OR expires > ?)",
      )
      .get(namespace, key, now);
  }

  private pathFor(file: string) {
    if (!valueFileName.test(file)) throw new Error("Invalid Slack cache file reference.");
    return join(this.root, "values", file);
  }

  private deleteFile(file: string) {
    rmSync(this.pathFor(file), { force: true });
  }

  private readFile(file: string): unknown {
    const path = this.pathFor(file);
    if (!lstatSync(path).isFile()) throw new Error("Slack cache requires local value files.");
    return JSON.parse(readFileSync(path, "utf8"));
  }

  private read(namespace: "value" | "queue", key: string): unknown {
    return this.db
      .transaction(() => {
        const row = this.cached(namespace, key, this.now());
        return row ? this.readFile(row.file) : null;
      })
      .immediate();
  }

  private change<T>(
    namespace: "value" | "queue",
    key: string,
    edit: (
      current: () => unknown,
      exists: boolean,
      now: number,
    ) => {
      result: T;
      next?: { value: unknown; ttlMs?: number } | null;
    },
  ): T {
    let written: string | undefined;
    let discarded: string[] = [];
    let result: T;
    try {
      result = this.db
        .transaction(() => {
          const now = this.now();
          const active = this.cached(namespace, key, now);
          const change = edit(() => (active ? this.readFile(active.file) : null), active !== null, now);
          if (change.next === undefined) return change.result;

          const removed = this.db
            .query<{ file: string }, [number, string, string]>(
              "DELETE FROM cache WHERE expires <= ? OR (namespace = ? AND key = ?) RETURNING file",
            )
            .all(now, namespace, key);
          discarded = removed.map(({ file }) => file);
          if (change.next === null) return change.result;

          const bytes = Buffer.from(JSON.stringify(change.next.value));
          const total = this.db
            .query<{ bytes: number }, []>("SELECT COALESCE(SUM(bytes), 0) as bytes FROM cache")
            .get()!;
          if (bytes.length > valueLimit || total.bytes + bytes.length > stateLimit) {
            throw new Error("Slack adapter state has reached its file capacity.");
          }

          written = `${crypto.randomUUID()}.json`;
          writeFileSync(join(this.root, "values", written), bytes, { flag: "wx", mode: 0o600, flush: true });
          this.db
            .query("INSERT INTO cache VALUES (?, ?, ?, ?, ?)")
            .run(namespace, key, written, bytes.length, change.next.ttlMs ? now + change.next.ttlMs : null);
          return change.result;
        })
        .immediate();
    } catch (error) {
      if (written) this.deleteFile(written);
      throw error;
    }
    for (const file of discarded) this.deleteFile(file);
    return result;
  }

  async get<T>(key: string) {
    return this.read("value", key) as T | null;
  }

  async set<T>(key: string, value: T, ttlMs?: number) {
    this.change("value", key, () => ({ result: undefined, next: { value, ttlMs } }));
  }

  async setIfNotExists(key: string, value: unknown, ttlMs?: number) {
    return this.change("value", key, (_, exists) =>
      exists ? { result: false } : { result: true, next: { value, ttlMs } },
    );
  }

  async delete(key: string) {
    this.change("value", key, () => ({ result: undefined, next: null }));
  }

  async appendToList(key: string, value: unknown, options?: { maxLength?: number; ttlMs?: number }) {
    this.change("value", key, (read) => {
      const values = asList(read());
      values.push(value);
      const trimmed = options?.maxLength ? values.slice(-options.maxLength) : values;
      return { result: undefined, next: { value: trimmed, ttlMs: options?.ttlMs } };
    });
  }

  async getList<T>(key: string) {
    return asList<T>(this.read("value", key));
  }

  async enqueue(threadId: string, entry: QueueEntry, maxSize: number) {
    return this.change("queue", threadId, (read, _, now) => {
      const entries = liveQueue(read(), now);
      if (entry.expiresAt > now) entries.push({ ...entry, message: entry.message.toJSON() });
      const remaining = maxSize > 0 ? entries.slice(-maxSize) : [];
      return {
        result: remaining.length,
        next: remaining.length ? { value: remaining, ttlMs: queueTtl(remaining, now) } : null,
      };
    });
  }

  async dequeue(threadId: string) {
    return this.change("queue", threadId, (read, _, now) => {
      const entries = liveQueue(read(), now);
      const entry = entries.shift();
      return {
        result: entry ? { ...entry, message: Message.fromJSON(entry.message) } : null,
        next: entries.length ? { value: entries, ttlMs: queueTtl(entries, now) } : null,
      };
    });
  }

  async queueDepth(threadId: string) {
    return liveQueue(this.read("queue", threadId), this.now()).length;
  }
}

const asList = <T>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);
const liveQueue = (value: unknown, now: number) =>
  asList<SavedQueueEntry>(value).filter((entry) => entry.expiresAt > now);
const queueTtl = (entries: SavedQueueEntry[], now: number) =>
  Math.max(...entries.map((entry) => entry.expiresAt)) - now;
