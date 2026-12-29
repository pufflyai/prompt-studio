import type { Database } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { timestampSortKey } from "../schemas/iso-timestamp";
import { countCaches, importDeclarations } from "./legacy-indexes";

// Work exclusively on a private, closed clone. Reject unmapped tables and columns.
export const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
export type Field = { name: string; kind: string; enumeration: boolean };

function integer(text: string) {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw Error("Unsafe sequence or integer");
  return value;
}
export function encode(field: Field, text: string | null) {
  if (text === null) return null;
  if (field.enumeration) return text;
  switch (field.kind) {
    case "bytea":
      return new Uint8Array(Buffer.from(text, "hex"));
    case "bool":
      return Number(text === "true");
    case "int8":
    case "int4":
      return integer(text);
    case "timestamptz":
      return `${timestampSortKey(text)}Z`;
    case "text":
    case "varchar":
    case "uuid":
    case "_text":
    case "jsonb":
      return text;
    default:
      throw Error(`Unhandled type ${field.kind}`);
  }
}
export function projection(field: Field) {
  const name = quote(field.name);
  if (field.kind === "bytea") return `encode(${name},'hex') AS ${name}`;
  if (field.kind === "_text") return `to_json(${name})::text AS ${name}`;
  // A JSON string that looks numeric is still a string. Avoid parsing the
  // value, including any integers too large to represent in JavaScript.
  return `${name}::text AS ${name}`;
}

export async function tableFields(tx: Transaction, db: Database, table: string) {
  const { rows: fields } = await tx.query<Field>(
    `SELECT column_name AS name,udt_name AS kind,
 EXISTS(SELECT 1 FROM pg_type WHERE typname=udt_name AND typtype='e') AS enumeration
 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`,
    [table],
  );
  const name = quote(table);
  const writable = db
    .query<{ name: string }, []>(`PRAGMA table_info(${name})`)
    .all()
    .map((row) => row.name);
  const legacyOnly = table === "operations" ? "receipt_indexed" : undefined;
  const derived = table === "resource_numbers" ? "shorthand" : legacyOnly;
  const stored = fields.filter((field) => field.name !== derived);
  if (
    !isDeepStrictEqual(writable.sort(), stored.map((field) => field.name).sort()) ||
    (derived && !fields.some((field) => field.name === derived))
  )
    throw Error(`Column mismatch for ${name}`);
  const columns = fields.map((f) => quote(f.name)).join(",");
  const selection = fields
    .map((field) =>
      field.name === legacyOnly
        ? "NOT EXISTS (SELECT 1 FROM json_each(receipt) fact WHERE NOT json_extract(fact.value,'$.indexed')) AS receipt_indexed"
        : quote(field.name),
    )
    .join(",");
  return { fields, columns, name, stored, selection };
}
async function transfer(tx: Transaction, db: Database, table: string) {
  const { fields, name, stored, selection } = await tableFields(tx, db, table);
  const columns = stored.map((f) => quote(f.name)).join(",");
  const insert = db.prepare(
    `INSERT INTO ${name}(${columns}) VALUES (${stored.map(() => "?").join(",")}) RETURNING ${selection}`,
  );
  const bindings = stored.map((field) => fields.indexOf(field));
  try {
    await tx.exec(
      `DECLARE snapshot_rows NO SCROLL CURSOR FOR SELECT ${fields.map(projection).join(",")} FROM public.${name}`,
    );
    for (;;) {
      const page = await tx.query<Record<string, string | null>>("FETCH 64 FROM snapshot_rows");
      if (!page.rows.length) break;
      for (const row of page.rows) {
        const expected = fields.map((field) => encode(field, row[field.name]!));
        const read = insert.values(...bindings.map((i) => expected[i]!))[0];
        if (!isDeepStrictEqual(read, expected)) throw Error(`Copied value mismatch for ${name}`);
      }
    }
    await tx.exec("CLOSE snapshot_rows");
  } finally {
    insert.finalize();
  }
}

async function sequences(tx: Transaction, db: Database) {
  const { rows } = await tx.query<{ relation: string; field: string; sequence: string }>(`
 SELECT c.relname AS relation,a.attname AS field,s.sequencename AS sequence
 FROM pg_class c JOIN pg_attribute a ON c.oid=a.attrelid
 JOIN pg_sequences s ON pg_get_serial_sequence(quote_ident(c.relname),a.attname)='public.'||quote_ident(s.sequencename)
 WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND s.schemaname='public'`);
  const expected = db
    .query("SELECT name FROM sqlite_schema WHERE type='table' AND sql LIKE '%AUTOINCREMENT%'")
    .values()
    .flat();
  if (!isDeepStrictEqual(rows.map((row) => row.relation).sort(), expected.sort())) throw Error("Missing sequence");
  for (const row of rows) {
    const {
      rows: [state],
    } = await tx.query<{ value: string; called: boolean }>(
      `SELECT last_value::text AS value,is_called AS called FROM public.${quote(row.sequence)}`,
    );
    if (!state) throw Error("Missing sequence state");
    const next = integer(state.value) - Number(!state.called);
    if (next < 0) throw Error("Invalid sequence position");
    const largest = db.query(`SELECT max(${quote(row.field)}) FROM ${quote(row.relation)}`).values()[0]![0];
    if (largest !== null && next < Number(largest)) throw Error("Unsafe sequence position");
    db.run("DELETE FROM sqlite_sequence WHERE name=?", [row.relation]);
    db.run("INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)", [row.relation, next]);
  }
}

export async function copySnapshot(source: PGlite, db: Database) {
  await source.transaction(async (tx) => {
    await tx.exec("SET TRANSACTION READ ONLY; SET LOCAL TIME ZONE 'UTC'");
    const sourceTables = await tx.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public'",
    );
    const caches = await countCaches(tx);
    const tables = sourceTables.rows
      .map((row) => row.tablename)
      .filter((name) => !caches.has(name))
      .sort();
    const dest = db
      .query("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .values()
      .flat();
    if (!isDeepStrictEqual(tables, dest.sort())) throw Error("Table mismatch");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec("PRAGMA defer_foreign_keys=ON");
      for (const table of [...tables, "sqlite_sequence"]) {
        if (db.query(`SELECT 1 FROM ${quote(table)} LIMIT 1`).get()) throw Error("Expected an empty stage");
      }
      for (const table of tables) await transfer(tx, db, table);
      await sequences(tx, db);
      importDeclarations(db);
      if (db.query("PRAGMA foreign_key_check").get()) throw Error("Invalid foreign key");
      if (!isDeepStrictEqual(db.query("PRAGMA integrity_check").values(), [["ok"]])) throw Error("Invalid stage");
      db.exec("COMMIT");
    } catch (error) {
      if (db.inTransaction) db.exec("ROLLBACK");
      throw error;
    }
  });
}
