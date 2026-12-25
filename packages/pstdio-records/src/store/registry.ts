import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { fieldKeys } from "../core/paths";
import type { KindSchema, Schema } from "../core/types";

export const sqlLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;

export const ownerOf = (kind: string) => {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(kind)) {
    throw new Error(`Kind must be owner-qualified: ${kind}`);
  }
  return kind.slice(0, kind.indexOf("/"));
};

export const jsonPath = (field: string) => {
  const keys = fieldKeys(field);
  if (
    !keys.length ||
    keys.some(
      (key) => !key || key.includes('"') || key.includes("\\") || [...key].some((char) => char.charCodeAt(0) < 32),
    )
  ) {
    throw new Error(`Invalid index path: ${field}`);
  }
  const path = `$${keys.map((key) => `.${JSON.stringify(key)}`).join("")}`;
  return sqlLiteral(path);
};
export const jsonField = (field: string) => (field === "id" ? "id" : `json_extract(val, ${jsonPath(field)})`);

const validateDefinition = (kind: string, definition: KindSchema) => {
  ownerOf(kind);
  for (const fields of definition.indexes ?? []) {
    if (!fields.length) throw new Error(`Empty index for ${kind}`);
    for (const field of fields) jsonField(field);
  }
  for (const pointer of definition.text ?? []) {
    if (!pointer.startsWith("/") || /~(?![01])/.test(pointer)) throw new Error(`Invalid text pointer: ${pointer}`);
  }
  if (definition.refs) jsonField(definition.refs);
};

export const readKinds = (db: Database) => {
  const schema: Schema = {};
  for (const row of db.query<{ kind: string; def: string }, []>("SELECT kind, def FROM kinds").all()) {
    schema[row.kind] = JSON.parse(row.def);
  }
  return schema;
};

/** Called in the same transaction as index creation and reference rebuilding. */
export const registerKinds = (db: Database, declarations: Schema) => {
  for (const [kind, definition] of Object.entries(declarations)) {
    validateDefinition(kind, definition);
    const old = db.query<{ indexes: string }, [string]>("SELECT indexes FROM kinds WHERE kind = ?").get(kind);
    const names: string[] = [];
    for (const fields of definition.indexes ?? []) {
      // The leading constant makes SQLite cost this as a seek on empty as well as populated files.
      const columns = ["kind", ...fields.filter((field) => field !== "id").map(jsonField), "id"];
      const hash = createHash("sha256")
        .update(JSON.stringify([kind, columns]))
        .digest("hex")
        .slice(0, 24);
      const name = `ixk_${hash}`;
      db.exec(
        `CREATE INDEX IF NOT EXISTS ${name} ON items (${columns.join(", ")}) WHERE kind = ${sqlLiteral(kind)} AND vdel = 0`,
      );
      names.push(name);
    }
    for (const name of old ? (JSON.parse(old.indexes) as string[]) : []) {
      if (!names.includes(name) && /^ixk_[a-f0-9]+$/.test(name)) db.exec(`DROP INDEX IF EXISTS ${name}`);
    }
    db.query("INSERT OR REPLACE INTO kinds VALUES (?, ?, ?)").run(
      kind,
      JSON.stringify(definition),
      JSON.stringify(names),
    );
  }
};
