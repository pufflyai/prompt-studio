import type { PGlite, Transaction } from "@electric-sql/pglite";

type Digest = { count: number; xxhash64: string };
type Fields = { textFields: number; nativeFields: number; assets: number };
type Owner = Digest &
  Fields & {
    id: number;
    projectId: string;
    extensionId: string;
    after: number;
    skipped: boolean;
    joined: boolean;
    live: number;
    tombstones: number;
    pending: number;
    documents: number;
    assetTransfers: number;
    links: number;
  };
type Inventory = { tables: (Digest & { name: string })[]; owners: Owner[] };
type Source = { name: string; order: string | null; owned: boolean };
type Row = Fields & {
  payload: string;
  first: number | null;
  second: number | null;
  deleted: boolean;
  pending: boolean;
};
const empty = (): Digest => ({ count: 0, xxhash64: "0000000000000000" });
const append = (unit: Digest, payload: string) => {
  unit.count++;
  unit.xxhash64 = Bun.hash
    .xxHash64(payload, BigInt(`0x${unit.xxhash64}`))
    .toString(16)
    .padStart(16, "0");
};

// Resolve the released schema from the clone itself. PostgreSQL quotes the identifiers.
// An unkeyed input would make a resume depend on physical heap order.
const sources = async (tx: Transaction) =>
  (
    await tx.query<Source>(`
 SELECT c.relname AS name,
 (SELECT string_agg('t.' || quote_ident(a.attname), ', ' ORDER BY k.ordinality)
  FROM pg_catalog.pg_index i
  CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(num,ordinality)
  JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.num
  WHERE i.indrelid=c.oid AND i.indisprimary AND k.ordinality<=i.indnkeyatts) AS "order",
 EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attname='owner_id'
   AND a.atttypid='integer'::regtype AND NOT a.attisdropped) AS owned
 FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
 ORDER BY c.relname COLLATE "C"`)
  ).rows;

const ownership = (table: Source) => {
  if (table.name === "resource_links") return "t.source_owner AS first,t.target_owner AS second";
  if (table.name === "owners") return "t.id AS first,NULL::integer AS second";
  if (table.name === "log_entries")
    return "(SELECT s.owner_id FROM public.log_streams s WHERE s.id=t.stream_id) AS first,NULL::integer AS second";
  return `${table.owned ? "t.owner_id" : "NULL::integer"} AS first,NULL::integer AS second`;
};

async function* orderedRows(tx: Transaction, table: Source) {
  if (!table.order) throw new Error(`Missing primary key for SQLite upgrade source ${table.name}`);
  const name = table.name.replaceAll('"', '""');
  const deleted = table.name === "records" ? "t.deleted" : "false";
  const pending = table.name === "operations" ? "t.envelope IS NOT NULL AND t.settled_epoch IS NULL" : "false";
  const counts =
    table.name === "records"
      ? `
    (SELECT count(*)::int FROM jsonb_object_keys(NULLIF(t.meta->'texts','null'::jsonb))) AS "textFields",
    (SELECT count(*)::int FROM jsonb_object_keys(t.native_sources)) AS "nativeFields",
    (t.asset IS NOT NULL AND t.asset <> 'null'::jsonb)::int AS assets`
      : '0 AS "textFields", 0 AS "nativeFields", 0 AS assets';
  await tx.exec(`DECLARE upgrade_input NO SCROLL CURSOR FOR
 SELECT row_to_json(t)::text AS payload,${ownership(table)},${deleted} AS deleted,${pending} AS pending,${counts}
 FROM public."${name}" t ORDER BY ${table.order}`);
  for (;;) {
    const { rows } = await tx.query<Row>("FETCH FORWARD 16 FROM upgrade_input");
    yield* rows;
    if (rows.length < 16) break;
  }
  await tx.exec("CLOSE upgrade_input");
}

const account = (owners: Map<number, Owner>, name: string, row: Row) => {
  for (const id of new Set([row.first, row.second])) {
    if (id === null) continue;
    const owner = owners.get(id);
    if (!owner) throw new Error(`Missing owner for SQLite upgrade source ${name}`);
    append(owner, `${name}\n${row.payload}`);
    if (name === "records") owner[row.deleted ? "tombstones" : "live"]++;
    owner.textFields += row.textFields;
    owner.nativeFields += row.nativeFields;
    owner.assets += row.assets;
    if (row.pending) owner.pending++;
    if (name === "documents") owner.documents++;
    if (name === "resource_links" && id === row.first) owner.links++;
    if (name === "asset_transfers") owner.assetTransfers++;
  }
};

// Physical rows only. Semantic verification of text graphs, bytes and visible values belongs
// to the converter. Never include a record value or a credential in the persisted inventory.
export const readSqliteUpgradeInventory = (engine: PGlite): Promise<Inventory> =>
  engine.transaction(async (tx) => {
    await tx.exec(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY; SET LOCAL TIME ZONE 'UTC'; SET LOCAL bytea_output='hex'",
    );
    const { rows } = await tx.query<
      Pick<Owner, "id" | "projectId" | "extensionId" | "joined" | "skipped"> & { after: string }
    >(
      'SELECT id,project_id AS "projectId",extension_id AS "extensionId", joined,skipped,"after"::text FROM public.owners ORDER BY id',
    );
    const owners = new Map<number, Owner>();
    for (const row of rows) {
      const after = Number(row.after);
      if (!Number.isSafeInteger(after) || after < 0) throw new Error("Invalid legacy owner cursor for SQLite upgrade");
      owners.set(row.id, {
        ...row,
        after,
        ...empty(),
        live: 0,
        tombstones: 0,
        pending: 0,
        documents: 0,
        assetTransfers: 0,
        links: 0,
        textFields: 0,
        nativeFields: 0,
        assets: 0,
      });
    }
    const tables = [];
    for (const table of await sources(tx)) {
      const digest = { name: table.name, ...empty() };
      for await (const row of orderedRows(tx, table)) {
        append(digest, row.payload);
        account(owners, table.name, row);
      }
      tables.push(digest);
    }
    return { tables, owners: [...owners.values()] };
  });

const changed = <K extends string | number, T extends Digest>(prior: T[], next: T[], key: (item: T) => K) => {
  const before = new Map(prior.map((item) => [key(item), item]));
  const after = new Map(next.map((item) => [key(item), item]));
  return [...new Set([...before.keys(), ...after.keys()])].filter((id) => {
    const a = before.get(id),
      b = after.get(id);
    return !a || !b || a.count !== b.count || a.xxhash64 !== b.xxhash64;
  });
};
export const changedUpgradeUnits = (prior: Inventory, next: Inventory) => ({
  tables: changed(prior.tables, next.tables, (t) => t.name),
  owners: changed(prior.owners, next.owners, (o) => o.id),
});
