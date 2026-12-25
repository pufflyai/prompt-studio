import { Database } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import { valueAt } from "../core/paths";
import type { JsonObject } from "../core/types";
import { DocumentStorage } from "./document-storage";
import type { Store } from "./store";

type Row = {
  id: string;
  owner: string;
  kind: string;
  val: string;
  canon: string | null;
  texts: Uint8Array | string | null;
};
type Difference = {
  id: string;
  owner: string;
  kind: string;
  value: JsonObject | null;
  target: string;
};

const scope = "vdel=0 AND owner!='core' AND (?1 IS NULL OR owner=?1)";

const replacementIds = (store: Store, db: Database, create: (owner: string) => string, owner?: string) => {
  const deleted = store.idx.db.query("SELECT 1 FROM items WHERE id=? AND vdel=1");
  const incoming = (source: Database) =>
    source.query(`SELECT 1 FROM refs JOIN items ON items.id=refs.src
    WHERE refs.dst=?2 AND (items.owner='core' OR (?1 IS NOT NULL AND items.owner!=?1)) LIMIT 1`);
  const current = incoming(store.idx.db);
  const saved = incoming(db);
  const ids = new Map<string, string>();
  const rows = db.query<{ id: string; owner: string }, [string | null]>(`SELECT id,owner FROM items WHERE ${scope}`);
  for (const row of rows.iterate(owner ?? null)) {
    if (!deleted.get(row.id)) continue;
    if (current.get(owner ?? null, row.id) || saved.get(owner ?? null, row.id))
      throw new Error("Deleted recovery target has references outside the restore scope");
    const id = create(row.owner);
    if (store.get(id)) throw new Error("Recovery item already exists");
    ids.set(row.id, id);
  }
  return ids;
};

// Use the complete mapping before visiting the first item, including cycles
// and records whose only change is a reference to a recreated target.
const retarget = (value: JsonObject, field: string | undefined, ids: Map<string, string>) => {
  if (!field || !ids.size) return;
  const links = valueAt(value, field);
  if (!links || typeof links !== "object" || Array.isArray(links)) return;
  for (const [key, details] of Object.entries(links)) {
    const separator = key.indexOf(":");
    if (separator < 1 || !details) continue;
    const id = ids.get(key.slice(separator + 1));
    if (!id) continue;
    const target = key.slice(0, separator + 1) + id;
    if (Object.hasOwn(links, target)) throw new Error("Duplicate restored reference");
    links[target] = details;
    delete links[key];
  }
};

/** Compare saved visible values, never replay the old queue or replace live replica metadata. */
export function* recoveryDifferences(
  store: Store,
  path: string,
  create: (owner: string) => string,
  extensionId?: string,
): Generator<Difference> {
  const db = new Database(path, { readonly: true });
  try {
    const documents = new DocumentStorage(path, db);
    const ids = replacementIds(store, db, create, extensionId);
    const rows = db.query<Row, [string | null]>(
      `SELECT id,owner,kind,val,canon,texts FROM items WHERE ${scope} ORDER BY id`,
    );
    for (const row of rows.iterate(extensionId ?? null)) {
      const { id, owner, kind } = row;
      if (!id.startsWith(`${owner}:`) || !kind.startsWith(`${owner}/`)) throw new Error("Invalid recovery item owner");
      const current = store.get(id);
      if (current && current.kind !== kind) throw new Error("Recovery item kind changed");
      const value = documents.restore(row).val;
      retarget(value, store.schema[kind]?.refs, ids);
      if (current && !current.vdeleted && isDeepStrictEqual(value, current.val)) continue;
      yield { id, kind, owner, value, target: ids.get(id) ?? id };
    }
    const saved = db.query("SELECT 1 FROM items WHERE id=? AND vdel=0");
    const live = store.idx.db.query<Pick<Row, "id" | "owner" | "kind">, [string | null]>(
      `SELECT id,owner,kind FROM items WHERE ${scope} ORDER BY id`,
    );
    for (const row of live.iterate(extensionId ?? null)) {
      if (!saved.get(row.id)) yield { ...row, value: null, target: row.id };
    }
  } finally {
    db.close();
  }
}
