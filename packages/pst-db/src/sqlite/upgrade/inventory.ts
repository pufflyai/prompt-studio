import { createHash } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { type OrderedRecord, verifyOrderedOperation } from "pst-sync/records";
import { type Asset, assetSchema, type Json } from "pst-sync-contracts";
import { operationAssets } from "../../services/extension-storage/ordered-assets";
import { decodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { decodeProjectionValue } from "../../services/extension-storage/record-projection-codec";
import { catalogState } from "./catalog";
import { verifyDocumentFiles } from "./documents";
import { type Roots, verifyCoreFiles } from "./files";

type Verify = (owner: { workbenchId: string; extensionId: string }, asset: Asset) => Promise<void>;
type Summary = { rows: number; digest: string };

type Version = {
  project_id: string;
  extension_id: string;
  asset: Json;
  base: Uint8Array | null;
  envelope: Uint8Array | null;
};
async function verifyVersion(row: Version, verify: Verify) {
  if (!row.project_id || !row.extension_id) throw Error("Missing asset owner");
  const owner = { workbenchId: row.project_id, extensionId: row.extension_id };
  const refs = row.envelope ? operationAssets(await verifyOrderedOperation(decodeOrderedJson(row.envelope))) : [];
  if (row.asset !== null) refs.push(assetSchema.parse(decodeProjectionValue(row.asset)));
  if (row.base) {
    const base = decodeOrderedJson<OrderedRecord | null>(row.base);
    const value = base?.value as { asset?: unknown } | undefined;
    if (value?.asset) refs.push(assetSchema.parse(value.asset));
  }
  for (const ref of refs) await verify(owner, ref);
  return refs.length;
}

async function assets(tx: Transaction, verify: Verify) {
  await tx.exec(`DECLARE versions NO SCROLL CURSOR FOR
 SELECT o.project_id,o.extension_id,r.asset,r.base,NULL::bytea AS envelope FROM records r LEFT JOIN owners o ON o.id=r.owner_id
 WHERE (r.asset IS NOT NULL AND r.asset<>'null'::jsonb) OR r.base IS NOT NULL
 UNION ALL SELECT o.project_id,o.extension_id,NULL,NULL,p.envelope FROM operations p LEFT JOIN owners o ON o.id=p.owner_id
 WHERE p.envelope IS NOT NULL AND p.settled_epoch IS NULL`);
  let count = 0;
  for (;;) {
    const page = await tx.query<Version>("FETCH 100 FROM versions");
    if (!page.rows.length) break;
    for (const row of page.rows) {
      count += await verifyVersion(row, verify);
    }
  }
  await tx.exec("CLOSE versions");
  return count;
}

// Hash PostgreSQL's encoding before the JS number conversion. The key order
// is stable across restored copies. Only one bounded page is held at a time.
async function summarize(tx: Transaction, table: string, keys: string | null) {
  const name = `"${table.replaceAll('"', '""')}"`;
  const order = keys ?? "to_jsonb(t)::text";
  await tx.exec(
    `DECLARE inventory NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS body FROM public.${name} t ORDER BY ${order}`,
  );
  const hash = createHash("sha256");
  let rows = 0;
  for (;;) {
    const page = await tx.query<{ body: string }>("FETCH 64 FROM inventory");
    if (!page.rows.length) break;
    for (const row of page.rows) hash.update(row.body).update("\n");
    rows += page.rows.length;
  }
  await tx.exec("CLOSE inventory");
  return { rows, digest: hash.digest("hex") };
}

// Inspect a restored, disconnected working copy. A matching inventory proves
// rollback of the released database, not that SQLite can serve every table.
export async function inventoryHome(pg: PGlite, verify: Verify, roots?: Roots) {
  return pg.transaction(async (tx) => {
    await tx.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    const invalid = await tx.query(
      "SELECT 1 FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated LIMIT 1",
    );
    if (invalid.rows.length) throw Error("Legacy home contains unvalidated constraints");
    const catalog = await tx.query<{ name: string; keys: string | null }>(`
 SELECT t.relname AS name,(SELECT string_agg(quote_ident(a.attname),',' ORDER BY part.n)
 FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS part(id,n)
 JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=part.id
 WHERE c.conrelid=t.oid AND c.contype='p') AS keys
 FROM pg_class t WHERE t.relnamespace='public'::regnamespace AND t.relkind IN ('r','p')
 ORDER BY t.relname`);
    const tables: Record<string, Summary> = Object.create(null);
    for (const table of catalog.rows) tables[table.name] = await summarize(tx, table.name, table.keys);
    const pending = await tx.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM operations WHERE envelope IS NOT NULL AND settled_epoch IS NULL",
    );
    await verifyCoreFiles(tx, roots);
    await verifyDocumentFiles(tx, roots);
    return { ...(await catalogState(tx)), tables, pending: pending.rows[0]!.count, assets: await assets(tx, verify) };
  });
}

export function compareInventory(
  before: Awaited<ReturnType<typeof inventoryHome>>,
  after: Awaited<ReturnType<typeof inventoryHome>>,
) {
  const all = new Set([...Object.keys(before.tables), ...Object.keys(after.tables)]);
  for (const table of all) {
    const saved = before.tables[table];
    const next = after.tables[table];
    if (!saved || !next || saved.rows !== next.rows || saved.digest !== next.digest)
      throw Error(`Rollback mismatch in ${table}`);
  }
  if (before.constraints !== after.constraints) throw Error("Rollback constraint mismatch");
  if (before.sequences !== after.sequences) throw Error("Rollback sequence mismatch");
  if (before.pending !== after.pending || before.assets !== after.assets) throw Error("Rollback inventory mismatch");
}
