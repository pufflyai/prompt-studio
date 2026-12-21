import type { Database } from "bun:sqlite";
import type { Transaction } from "@electric-sql/pglite";
import { coreOwnerId } from "pst-sync/records";
import { devicePreferencePages } from "./sqlite-upgrade-defaults";
import { stageLegacyHistory } from "./sqlite-upgrade-history";
import { withPlannedClone } from "./sqlite-upgrade-plan";
import {
  devicePreferenceAddress,
  devicePreferenceFilter,
  type LegacyPreferenceSource,
  legacyPreferenceSource,
} from "./sqlite-upgrade-preferences";
import { type LegacyRecordSource, legacyRecordSource } from "./sqlite-upgrade-records";
import { seenIdentity } from "./sqlite-upgrade-seen";
import { commitSqliteSwitch, type SwitchPhase } from "./sqlite-upgrade-switch";

// Include admission receipts added since the plan, so a replay cannot submit work twice.
const tables = [
  "projects",
  "extensions",
  "project_extensions",
  "files",
  "workspaces",
  "sessions",
  "session_queue_entries",
  "session_submissions",
  "credentials",
  "automation_tokens",
  "notifications",
  "device_preferences",
] as const;
type Table = (typeof tables)[number];
type Value = string | number | null;
type Column = { name: string; udt_name: string };
type Cursor = { signature: string; copied: number };
type Target = { sqlite: Database; close: () => void };
type Progress = { table: Table; copied: number };
const source = (table: Table) => (table === "device_preferences" ? "preferences" : table);
const key = (table: Table) => `upgrade.core.${table}`;
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

// Keep JSON numbers out of JavaScript. Cast arrays in PostgreSQL and normalize UTC timestamps
// to the same millisecond precision as the public API.
const projection = ({ name, udt_name }: Column) => {
  const col = quote(name);
  switch (udt_name) {
    case "timestamptz":
      return `to_char(${col},'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
    case "jsonb":
      return `${col}::text`;
    case "_text":
      return `array_to_json(${col})::text`;
    case "bool":
      return `${col}::integer`;
    case "text":
    case "int4":
    case "int8":
    case "session_status":
    case "extension_source_kind":
    case "extension_load_status":
      return col;
    default:
      throw new Error(`Unsupported SQLite upgrade column ${name} (${udt_name})`);
  }
};
const layout = async (tx: Transaction, db: Database, table: Table) => {
  const fields = db.query<{ name: string; pk: number }, []>(`PRAGMA table_info("${table}")`).all();
  const columns = (
    await tx.query<Column>(
      "SELECT column_name AS name,udt_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1",
      [source(table)],
    )
  ).rows.filter((c) => table !== "device_preferences" || c.name !== "sync");
  if (
    !columns.length ||
    columns.length !== fields.length ||
    columns.some((c) => !fields.some((f) => f.name === c.name))
  )
    throw new Error(`SQLite upgrade schema mismatch for ${table}`);
  const names = columns.map((c) => quote(c.name));
  const keys = fields
    .filter((f) => f.pk)
    .sort((a, b) => a.pk - b.pk)
    .map((f) => quote(f.name));
  const filter = table === "device_preferences" ? `WHERE ${devicePreferenceFilter}` : "";
  const select = columns.map((c) => `${projection(c)} AS ${quote(c.name)}`).join(",");
  const sql = `SELECT ${select} FROM public."${source(table)}" ${filter} ORDER BY ${keys.join(",")}`;
  return { sql, names, keys, columns };
};

const values = (row: Record<string, Value>, columns: Column[]) =>
  columns.map((c) => {
    const value = row[c.name];
    if (c.udt_name === "int8" && value !== null) {
      const n = Number(value);
      if (!Number.isSafeInteger(n)) throw new Error(`SQLite upgrade cannot preserve ${c.name}`);
      return n;
    }
    return value!;
  });

async function* corePages(tx: Transaction, sql: string, extra?: ReturnType<typeof devicePreferencePages>) {
  await tx.exec(`DECLARE core_rows NO SCROLL CURSOR FOR ${sql}`);
  for (;;) {
    const { rows } = await tx.query<Record<string, Value>>("FETCH FORWARD 1000 FROM core_rows");
    if (!rows.length) break;
    yield rows;
  }
  await tx.exec("CLOSE core_rows");
  if (extra) yield* extra;
}

const copyTable = async (
  tx: Transaction,
  db: Database,
  table: Table,
  cursor: Cursor,
  extra: ReturnType<typeof devicePreferencePages> | undefined,
  progress?: (p: Progress) => void,
) => {
  const { sql, names, keys, columns } = await layout(tx, db, table);
  const insert = db.query(`INSERT INTO "${table}" (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`);
  const read = db.query(`SELECT ${names.join(",")} FROM "${table}" WHERE ${keys.map((k) => `${k}=?`).join(" AND ")}`);
  const indexes = keys.map((k) => names.indexOf(k));
  let offset = 0;
  let digest = 0n;
  const fail = () => new Error(`SQLite core verification failed for ${table}`);
  for await (const rows of corePages(tx, sql, extra)) {
    const copying = offset >= cursor.copied;
    if (!copying && offset + rows.length > cursor.copied) throw fail();
    db.transaction(() => {
      for (const row of rows) {
        const input = values(table === "device_preferences" ? devicePreferenceAddress(row) : row, columns);
        if (copying) insert.run(...input);
        // Also re-verify the committed prefix on restart. Never repair damaged output
        // by replacing a parent row and cascading away the child's committed prefix.
        const actual = read.values(...indexes.map((i) => input[i]!))[0];
        if (!actual || input.some((value, i) => value !== actual[i])) throw fail();
        // Both sides match byte for byte, including PostgreSQL-normalized JSONB.
        // Hash the read-back in source key order without rounding large JSON numbers.
        digest = Bun.hash.xxHash64(JSON.stringify(actual), digest);
      }
      offset += rows.length;
      if (copying)
        db.run("UPDATE meta SET value=? WHERE key=?", [JSON.stringify({ ...cursor, copied: offset }), key(table)]);
    })();
    if (copying) progress?.({ table, copied: offset });
  }
  if (offset < cursor.copied || db.query(`SELECT count(*) FROM "${table}"`).values()[0]?.[0] !== offset) throw fail();
  return { count: offset, xxhash64: digest.toString(16).padStart(16, "0") };
};

type Plan = Parameters<Parameters<typeof withPlannedClone>[1]>[0];
const storedCursor = (db: Database, table: Table) => {
  const saved = db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key=?").get(key(table));
  if (!saved) return;
  const cursor: Cursor = JSON.parse(saved.value);
  if (!Number.isSafeInteger(cursor?.copied) || cursor.copied < 0 || typeof cursor.signature !== "string")
    throw new Error("Invalid SQLite upgrade cursor");
  return cursor;
};

const sourceSignature = (plan: Plan, table: Table, startedAt: number) => {
  const digest = plan.inventory.tables.find((t) => t.name === source(table));
  if (!digest) throw new Error(`Missing upgrade table ${table}`);
  if (table !== "device_preferences") return JSON.stringify(digest);
  const anonymous = plan.inventory.owners.filter((owner) => seenIdentity(owner)?.reader === null);
  const hostDocuments = plan.inventory.owners.filter((owner) => owner.extensionId === coreOwnerId && owner.documents);
  return JSON.stringify([
    4,
    digest,
    anonymous,
    hostDocuments,
    anonymous.length || hostDocuments.length ? startedAt : null,
  ]);
};

const checkpoints = (db: Database, plan: Plan, startedAt: number) =>
  db.transaction(() => {
    const cursors = new Map<Table, Cursor>();
    const restart: Table[] = [];
    for (const table of tables) {
      const signature = sourceSignature(plan, table, startedAt);
      const previous = storedCursor(db, table);
      if (!previous && db.query(`SELECT 1 FROM "${table}" LIMIT 1`).get())
        throw new Error("Unrecognized SQLite upgrade data");
      if (restart.length || previous?.signature !== signature) {
        restart.push(table);
        cursors.set(table, { signature, copied: 0 });
      } else cursors.set(table, previous);
    }
    // A changed parent invalidates its dependent suffix. Clear children first, atomically
    // with cursor replacement. This target is private to the offline upgrade.
    for (const table of restart.reverse()) {
      db.run(`DELETE FROM "${table}"`);
      db.run("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)", [key(table), JSON.stringify(cursors.get(table))]);
    }
    return cursors;
  })();

// Retired positions may still be referenced by admission receipts. The last surviving
// queue row is not a safe high-water mark, including when the queue is empty.
const preserveQueueSequence = async (tx: Transaction, db: Database) => {
  const { rows } = await tx.query<{ position: string | null }>(
    "SELECT pg_sequence_last_value(pg_get_serial_sequence('public.session_queue_entries','queue_position')::regclass)::text AS position",
  );
  const position = Number(rows[0]!.position);
  if (!Number.isSafeInteger(position) || position < 0) throw new Error("Invalid legacy queue sequence");
  db.transaction(() => {
    const row = db
      .query<{ seq: number }, []>("SELECT seq FROM sqlite_sequence WHERE name='session_queue_entries'")
      .get();
    const high = db.query("SELECT coalesce(max(queue_position),0) FROM session_submissions").values()[0]![0];
    const floor = Math.max(position, Number(high));
    if (row && row.seq >= floor) return;
    if (row) db.run("UPDATE sqlite_sequence SET seq=? WHERE name='session_queue_entries'", [floor]);
    else db.run("INSERT INTO sqlite_sequence(name,seq) VALUES ('session_queue_entries',?)", [floor]);
  })();
};

export const copyLegacyCore = (
  input: Parameters<typeof withPlannedClone>[0],
  open: () => Target & {
    afterVerification?: (history: Awaited<ReturnType<typeof stageLegacyHistory>>) => void;
    stageSpaces?: (source: LegacyPreferenceSource, records: LegacyRecordSource) => Promise<void>;
  },
  progress?: (p: Progress) => void,
  publish?: (phase: SwitchPhase) => void,
) =>
  withPlannedClone(
    input,
    async (plan, engine, backup, files, recovery) => {
      publish?.("copying");
      const { sqlite, close, stageSpaces, afterVerification } = open();
      try {
        if (publish && (!stageSpaces || !afterVerification || plan.changed.tables.length || plan.changed.owners.length))
          throw new Error("SQLite switch requires the complete unchanged import");
        const cursors = checkpoints(sqlite, plan, input.startedAt);
        const verified = await engine.transaction(async (tx) => {
          await tx.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY; SET LOCAL TIME ZONE 'UTC'");
          const records = legacyRecordSource(tx, plan.inventory, files, recovery);
          const counts: Partial<Record<Table, number>> = {};
          const fingerprints: Partial<Record<Table, string>> = {};
          for (const table of tables) {
            const { count, xxhash64 } = await copyTable(
              tx,
              sqlite,
              table,
              cursors.get(table)!,
              table === "device_preferences" ? devicePreferencePages(tx, files, records, input.startedAt) : undefined,
              progress,
            );
            counts[table] = count;
            fingerprints[table] = xxhash64;
          }
          await preserveQueueSequence(tx, sqlite);
          const history = await stageLegacyHistory(tx, sqlite, backup);
          await stageSpaces?.(legacyPreferenceSource(tx, cursors.get("device_preferences")!.signature), records);
          return { counts, fingerprints, history };
        });
        if (
          sqlite.query("PRAGMA foreign_key_check").get() ||
          sqlite.query("PRAGMA quick_check").values()[0]?.[0] !== "ok"
        )
          throw new Error("SQLite core integrity check failed");
        afterVerification?.(verified.history);
        if (publish && sqlite.query("SELECT value FROM meta WHERE key='converted'").values()[0]?.[0] !== "true")
          throw new Error("Cannot publish an unverified SQLite database");
        // Make the main database self-contained before a later step can move it.
        const writes = Number(sqlite.query("SELECT total_changes()").values()[0]![0]);
        const [busy] = sqlite.query("PRAGMA wal_checkpoint(TRUNCATE)").values()[0]!;
        if (busy !== 0) throw new Error("SQLite staging checkpoint is busy");
        return { ...verified, writes, changed: plan.changed };
      } finally {
        close();
      }
    },
    publish ? () => commitSqliteSwitch(input, publish) : undefined,
  );
