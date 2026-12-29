import type { Database, SQLQueryBindings } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { fingerprint, type Json } from "pst-sync-contracts";
import { decodeProjectionValue } from "../../services/extension-storage/record-projection-codec";
import { encode, type Field, projection, quote, tableFields } from "./snapshot";

// New SQLite edits must remain visible after rollback. Restore into an empty
// database made by the legacy schema, never by changing the retained backup.
function parameter(field: Field, n: number) {
  const value = `$${n}::text`;
  switch (field.kind) {
    case "bytea":
      return `decode(${value},'hex')`;
    case "_text":
      return `CASE WHEN ${value} IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(${value}::jsonb)) END`;
    default:
      return `${value}::${quote(field.kind)}`;
  }
}
function bind(field: Field, value: SQLQueryBindings) {
  if (value === null) return null;
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  if (field.kind === "bool") return value ? "true" : "false";
  return String(value);
}
function comparable(field: Field, value: SQLQueryBindings) {
  if (typeof value === "string" && (field.kind === "jsonb" || field.kind === "_text")) return JSON.parse(value);
  if (typeof value === "string" && field.kind === "timestamptz") return encode(field, value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  return value;
}
function* pages<T>(stream: Iterable<T>) {
  let page: T[] = [];
  for (const row of stream) {
    page.push(row);
    if (page.length === 64) {
      yield page;
      page = [];
    }
  }
  if (page.length) yield page;
}

async function restoreTable(tx: Transaction, db: Database, table: string) {
  const { fields, columns, name, selection } = await tableFields(tx, db, table);
  const read = db.prepare<Record<string, SQLQueryBindings>, []>(`SELECT ${selection} FROM ${name}`);
  const returning = fields.map(projection).join(",");
  try {
    for (const rows of pages(read.iterate())) {
      if (table === "owners") for (const row of rows) row.record_indexes = await legacyDeclarations(row);
      const args: (string | null)[] = [];
      const tuples = rows.map(
        (row) => `(${fields.map((field) => parameter(field, args.push(bind(field, row[field.name]!)))).join(",")})`,
      );
      const result = await tx.query<Record<string, string | null>>(
        `INSERT INTO public.${name}(${columns}) OVERRIDING SYSTEM VALUE VALUES ${tuples.join(",")} RETURNING ${returning}`,
        args,
      );
      if (result.rows.length !== rows.length) throw Error(`Incomplete rollback of ${name}`);
      for (const [i, row] of rows.entries()) {
        for (const field of fields) {
          const roundtrip = encode(field, result.rows[i]![field.name]!);
          if (!isDeepStrictEqual(comparable(field, roundtrip), comparable(field, row[field.name]!)))
            throw Error(`Rollback mismatch for ${name}.${field.name}`);
        }
      }
    }
  } finally {
    read.finalize();
  }
  const count = db.query(`SELECT count(*) FROM ${name}`).values()[0]![0];
  const restored = await tx.query<{ n: number }>(`SELECT count(*)::int as n FROM public.${name}`);
  if (restored.rows[0]?.n !== count) throw Error(`Row count mismatch for ${name}`);
}

export async function restoreLegacy(db: Database, target: PGlite) {
  await target.transaction(async (tx) => {
    const tables = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
    const actual = await tx.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname='public'",
    );
    if (!isDeepStrictEqual(actual.rows.map((row) => row.name).sort(), tables)) throw Error("Table mismatch");
    const pending = new Set(tables);
    await tx.exec(`SET LOCAL TIME ZONE 'UTC'; TRUNCATE ${tables.map(quote).join(",")} RESTART IDENTITY`);
    while (pending.size) {
      const next = [...pending].find((table) =>
        db
          .query<{ table: string }, []>(`PRAGMA foreign_key_list(${quote(table)})`)
          .all()
          .every((ref) => ref.table === table || !pending.has(ref.table)),
      );
      if (!next) throw Error("Cyclic foreign keys during rollback");
      await restoreTable(tx, db, next);
      pending.delete(next);
    }
    await restoreSequences(tx, db);
  });
}

async function restoreSequences(tx: Transaction, db: Database) {
  const sequences = await tx.query<{
    name: string;
    field: string;
    sequence: string;
  }>(`SELECT c.relname AS name,a.attname AS field,pg_get_serial_sequence(quote_ident(c.relname),a.attname) AS sequence
 FROM pg_class c JOIN pg_attribute a ON c.oid=a.attrelid WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND pg_get_serial_sequence(quote_ident(c.relname),a.attname) IS NOT NULL`);
  const expected = db
    .query("SELECT name FROM sqlite_schema WHERE type='table' AND sql LIKE '%AUTOINCREMENT%'")
    .values()
    .flat()
    .sort();
  if (!isDeepStrictEqual(expected, sequences.rows.map((row) => row.name).sort())) throw Error("Missing sequence");
  for (const { name, sequence, field } of sequences.rows) {
    const rows = db.query("SELECT seq FROM sqlite_sequence WHERE name=?").values(name);
    const maximum = db.query(`SELECT max(${quote(field)}) FROM ${quote(name)}`).values()[0]![0];
    if (rows.length === 0 && maximum === null) continue;
    const position = Number(rows[0]?.[0]);
    if (rows.length !== 1 || !Number.isSafeInteger(position) || position < 0 || position < Number(maximum))
      throw Error("Invalid sequence position");
    if (position) await tx.query("SELECT setval($1::regclass,$2::bigint,true)", [sequence, position]);
  }
}

// The legacy reader uses names in cursor identities. Rebuild view names
// without claiming a PostgreSQL index exists.
async function legacyDeclarations(row: Record<string, SQLQueryBindings>) {
  const declarations: Record<string, Json> = JSON.parse(String(row.record_indexes));
  const entries = await Promise.all(
    Object.entries(declarations).map(async ([name, definition]) => {
      const index = decodeProjectionValue(definition);
      const digest = await fingerprint([String(row.project_id), String(row.extension_id), Number(row.id), index]);
      return [name, { definition, database_name: "storage_view_" + digest }];
    }),
  );
  return JSON.stringify(Object.fromEntries(entries));
}
