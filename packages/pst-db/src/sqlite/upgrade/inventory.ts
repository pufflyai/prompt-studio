import { createHash } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { type Asset, assetSchema } from "pst-sync-contracts";

type Verify = (owner: { workbenchId: string; extensionId: string }, asset: Asset) => Promise<void>;
type Summary = { rows: number; digest: string };

async function assets(tx: Transaction, verify: Verify) {
  await tx.exec(`DECLARE versions NO SCROLL CURSOR FOR
 SELECT o.project_id,o.extension_id,r.asset FROM records r LEFT JOIN owners o ON o.id=r.owner_id
 WHERE r.asset IS NOT NULL AND r.asset<>'null'::jsonb AND NOT r.deleted`);
  let count = 0;
  for (;;) {
    const page = await tx.query<{ project_id: string; extension_id: string; asset: unknown }>(
      "FETCH 100 FROM versions",
    );
    if (!page.rows.length) break;
    for (const row of page.rows) {
      if (!row.project_id || !row.extension_id) throw Error("Missing asset owner");
      await verify({ workbenchId: row.project_id, extensionId: row.extension_id }, assetSchema.parse(row.asset));
      count++;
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
export async function inventoryHome(pg: PGlite, verify: Verify) {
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
    return { tables, pending: pending.rows[0]!.count, assets: await assets(tx, verify) };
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
  if (before.pending !== after.pending || before.assets !== after.assets) throw Error("Rollback inventory mismatch");
}
