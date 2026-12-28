import type { Database } from "bun:sqlite";
import { type OrderedRecord, orderedBody } from "pst-sync/records";
import { type Json, jsonSchema } from "pst-sync-contracts";
import { key } from "./record-pages";

interface Slice {
  position: string;
  group: string;
  fields: Json;
}

export type ProjectRecord = (value: Json, id: string) => Slice | undefined;
function projectionWriter(db: Database, project: ProjectRecord) {
  const replace = db.query(
    "INSERT INTO projection VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET position=excluded.position,category=excluded.category,fields=excluded.fields",
  );
  const forget = db.query("DELETE FROM projection WHERE id=?");
  const publish = (record: OrderedRecord) => {
    const id = key(record.recordId);
    const row = record.deleted ? undefined : project(orderedBody(record).value, id);
    if (row) replace.run(id, key(row.position), key(row.group), JSON.stringify(jsonSchema.parse(row.fields)));
    else forget.run(id);
  };

  return publish;
}

// Rebuilding an experimental layout is an explicit offline operation. Readers see
// either the previous complete layout or the next one.
export function rebuild(db: Database, project: ProjectRecord) {
  const publish = projectionWriter(db, project);
  db.exec("DELETE FROM projection");
  const page = db.query<{ body: string; id: string }, [string]>(
    "SELECT id,body FROM records WHERE id>? ORDER BY id LIMIT 100",
  );
  let after = "";
  for (;;) {
    const rows = page.all(after);
    if (!rows.length) return;
    for (const row of rows) publish(JSON.parse(row.body) as OrderedRecord);
    after = rows.at(-1)!.id;
  }
}

export function recordWriter(db: Database, project: ProjectRecord) {
  const save = db.query("INSERT INTO records VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body");
  const publish = projectionWriter(db, project);
  const replace = (id: string, record: OrderedRecord | undefined) => {
    if (!record) {
      db.run("DELETE FROM projection WHERE id=?", [id]);
      db.run("DELETE FROM records WHERE id=?", [id]);
      return;
    }
    save.run(key(record.recordId), JSON.stringify(record));
    publish(record);
  };
  return replace;
}
