import type { Database } from "bun:sqlite";
import type { PGlite } from "@electric-sql/pglite";
import type { Json } from "pst-sync-contracts";

interface Principal {
  projectId: string;
  managerOrigin: string;
  accountId: string;
}

interface Row {
  owner_id: number;
  project_id: string;
  extension_id: string;
  device_id: string;
  kind: string;
  record_id: string;
  value: string | null;
  seed_id: string | null;
  pending_id: string | null;
}

function identity(owner: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(owner);
  } catch {
    throw Error("Uncertain private history owner");
  }
  if (!Array.isArray(decoded) || decoded.length !== 3 || JSON.stringify(decoded) !== owner)
    throw Error("Uncertain private history owner");
  const [kind, origin, account] = decoded;
  if (
    kind !== "pstdio.personal-history.logs-v2" ||
    typeof origin !== "string" ||
    typeof account !== "string" ||
    !account.trim() ||
    !URL.canParse(origin)
  )
    throw Error("Uncertain private history owner");
  const manager = new URL(origin);
  if (
    !["https:", "http:"].includes(manager.protocol) ||
    manager.username ||
    manager.password ||
    manager.hash ||
    manager.search
  )
    throw Error("Uncertain private history owner");
  return account;
}

function verifyIdentity(row: Row) {
  const account = identity(row.extension_id);
  if (!row.project_id || !row.device_id || !row.record_id) throw Error("Uncertain private history owner");
  if (!["sessions", "workspaces", "queues", "workspace_sessions", "heads", "publications"].includes(row.kind))
    throw Error("Uncertain private history owner");
  if (row.value === null) return;
  const value = JSON.parse(row.value);
  if (value?.id !== row.record_id || ("project_id" in value && value.project_id !== row.project_id))
    throw Error("Uncertain private history owner");
  const device = value.device;
  if (
    (device !== undefined || !["heads", "publications"].includes(row.kind)) &&
    (device?.id !== row.device_id || device.ownerId !== account)
  )
    throw Error("Uncertain private history owner");
}

const columns = "project,owner,kind,device,record,value,seed";
const schema = `(
 project TEXT NOT NULL, owner TEXT NOT NULL,kind TEXT NOT NULL,device TEXT NOT NULL,record TEXT NOT NULL,
 value TEXT,seed TEXT,PRIMARY KEY(project,owner,kind,device,record)
 ) WITHOUT ROWID`;

// Offline staging on a private copy after the released upgrader has handled the
// 0.48 cutoff. Never assign an ambiguous row to whoever happens to be logged in.
export async function stagePrivateIndex(source: PGlite, db: Database) {
  db.exec(`CREATE TEMP TABLE staged_history ${schema}`);
  try {
    const insert = db.query("INSERT INTO temp.staged_history VALUES(?,?,?,?,?,?,?)");
    await source.transaction(async (tx) => {
      const other = await tx.query("SELECT 1 FROM history_sources LIMIT 1");
      if (other.rows.length) throw Error("Active private log sources require separate staging");
      let after: [number, string, string, string] = [-1, "", "", ""];
      for (;;) {
        const page = await tx.query<Row>(
          `SELECT h.owner_id,o.project_id,o.extension_id,h.device_id,h.kind,h.record_id,h.value::text AS value,h.seed_id,h.pending_id
      FROM history_rows h LEFT JOIN owners o ON h.owner_id=o.id
      WHERE (h.owner_id,h.kind,h.device_id,h.record_id)>($1,$2,$3,$4)
      ORDER BY h.owner_id,h.kind,h.device_id,h.record_id LIMIT 100`,
          after,
        );
        if (!page.rows.length) break;
        for (const row of page.rows) {
          verifyIdentity(row);
          if (row.pending_id !== null) throw Error("Active private edits require separate staging");
          insert.run(row.project_id, row.extension_id, row.kind, row.device_id, row.record_id, row.value, row.seed_id);
          after = [row.owner_id, row.kind, row.device_id, row.record_id];
        }
      }
    });
    db.transaction(() => {
      db.exec(`CREATE TABLE IF NOT EXISTS main.private_history ${schema}`);
      const mismatch = db
        .query(`SELECT ${columns} FROM main.private_history EXCEPT SELECT ${columns} FROM temp.staged_history LIMIT 1`)
        .get();
      if (mismatch) throw Error("Private history source changed");
      db.exec(`INSERT OR IGNORE INTO main.private_history SELECT ${columns} FROM temp.staged_history`);
    }).immediate();
  } finally {
    db.exec("DROP TABLE temp.staged_history");
  }
}

export function readPrivateIndex(db: Database, who: Principal, kind: string, device: string, record: string) {
  const owner = JSON.stringify(["pstdio.personal-history.logs-v2", who.managerOrigin, who.accountId]);
  identity(owner);
  const result = db
    .query<{ value: string | null }, [string, string, string, string, string]>(
      "SELECT value FROM main.private_history WHERE project=? AND owner=? AND kind=? AND device=? AND record=?",
    )
    .get(who.projectId, owner, kind, device, record);
  if (!result) return undefined;
  return result.value === null ? null : (JSON.parse(result.value) as Json);
}
