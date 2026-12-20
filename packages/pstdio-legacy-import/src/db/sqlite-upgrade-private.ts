import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@electric-sql/pglite";
import { fingerprint, type Json, type StorageLogEntry } from "pst-sync-contracts";
import { decodeLogValue } from "../services/extension-storage/ordered-log-sql";
import { validateEntry } from "../services/extension-storage/ordered-log-writes";
import type { storage_personal_history } from "./schemas/storage-personal-history";
import type { LegacyRecordOwner } from "./sqlite-upgrade-records";
import { checkSessionMarkers } from "./sqlite-upgrade-session-logs";

const v1 = "pstdio.personal-history.logs-v1";
const v2 = "pstdio.personal-history.logs-v2";
export const privateIdentity = (owner: LegacyRecordOwner) => {
  if (!owner.extensionId.startsWith('["pstdio.personal-history.logs-')) return;
  const [version, managerOrigin, accountId] = JSON.parse(owner.extensionId);
  if (
    ![v1, v2].includes(version) ||
    typeof managerOrigin !== "string" ||
    !managerOrigin ||
    typeof accountId !== "string" ||
    !accountId ||
    JSON.stringify([version, managerOrigin, accountId]) !== owner.extensionId ||
    owner.live ||
    owner.tombstones ||
    owner.joined ||
    owner.links ||
    owner.pending ||
    owner.assetTransfers
  )
    throw new Error("Unresolved legacy private history identity");
  return { version, managerOrigin, accountId };
};

export const privateGroups = async (tx: Transaction, owners: LegacyRecordOwner[], device: string) => {
  const groups = [];
  for (const owner of owners) {
    const principal = privateIdentity(owner);
    if (!principal) continue;
    const { managerOrigin, accountId, version } = principal;
    if (version === v1) {
      if (
        !owners.some(
          (o) => o.projectId === owner.projectId && o.extensionId === JSON.stringify([v2, managerOrigin, accountId]),
        )
      )
        throw new Error("Unmigrated private history");
      continue;
    }
    const result = await tx.query<{ migrated: boolean; count: number }>(
      `
     SELECT history_migrated AS migrated,(SELECT count(*)::int FROM history_rows WHERE owner_id=$1 AND kind NOT IN ('heads','publications','workspace_sessions')) AS count FROM owners WHERE id=$1`,
      [owner.id],
    );
    const current = result.rows[0]!;
    if (!current.migrated) throw new Error("Unmigrated private history");
    groups.push({ owner, managerOrigin, accountId, count: current.count });
  }
  if (groups.length) {
    const { rows } = await tx.query<{ value: unknown }>(
      `SELECT value FROM preferences WHERE scope='global' AND scope_id='global' AND extension_id='' AND key='environment_id'`,
    );
    if (!device || rows[0]?.value !== device) throw new Error("Private history device mismatch");
  }
  return groups;
};

type Row = typeof storage_personal_history.$inferSelect & {
  previous: Json;
  head: Json;
  publication: Json;
  streamHead: string | null;
  hasSource: boolean;
  sources: number;
  seq: string | null;
  writer: string | null;
  entry: Uint8Array | null;
  fingerprint: string | null;
};
const verifyPending = async (row: Row) => {
  if (row.pending_id === null) return;
  if (!row.pending_id || !row.entry || !row.seq || !row.writer)
    throw new Error("Missing pending private history entry");
  const entry = decodeLogValue<StorageLogEntry>(row.entry);
  validateEntry(entry);
  const delta = {
    deviceId: row.device_id,
    kind: row.kind,
    id: row.record_id,
    value: row.value,
    ...(row.seed_id && { seedId: row.seed_id }),
  };
  if (
    entry.id !== row.pending_id ||
    entry.writerId !== row.writer ||
    row.writer !== (row.seed_id ?? row.device_id) ||
    (await fingerprint(entry as unknown as Json)) !== row.fingerprint ||
    !isDeepStrictEqual(entry.value, delta)
  )
    throw new Error("Pending private history entry mismatch");
};

type Projections = Map<string, { kind: string; pendingId: string; sequence: bigint }[]>;
const privateRow = async (row: Row, projections: Projections) => {
  if (Number(row.sources) > 1 || (!row.pending_id && (!row.hasSource || !isDeepStrictEqual(row.previous, row.value))))
    throw new Error("Ambiguous private history sources");
  await verifyPending(row);
  const key = JSON.stringify([row.device_id, row.record_id]);
  if (["heads", "publications", "workspace_sessions"].includes(row.kind)) {
    if (row.pending_id) {
      const markers = projections.get(key) ?? [];
      markers.push({ kind: row.kind, pendingId: row.pending_id, sequence: BigInt(row.seq!) });
      projections.set(key, markers);
    }
    return;
  }
  const markers = row.kind === "sessions" ? (projections.get(key) ?? []) : [];
  if (markers.length) projections.delete(key);
  return {
    markers,
    sequence: row.seq ? BigInt(row.seq) : null,
    kind: row.kind,
    head: row.head,
    publication: row.publication,
    streamHead: row.streamHead,
    deviceId: row.device_id,
    id: row.record_id,
    value: row.value,
    hasSource: row.hasSource,
    previous: row.previous,
    pendingId: row.pending_id,
  };
};
export async function* privatePages(tx: Transaction, ownerId: number) {
  await checkSessionMarkers(tx, ownerId);
  const orphan = await tx.query(
    `SELECT 1 FROM history_sources s WHERE owner_id=$1 AND NOT EXISTS
    (SELECT 1 FROM history_rows r WHERE (r.owner_id,r.kind,r.device_id,r.record_id)=(s.owner_id,s.kind,s.device_id,s.record_id)) LIMIT 1`,
    [ownerId],
  );
  if (orphan.rows.length) throw new Error("Unresolved private history source");
  await tx.query(
    `DECLARE legacy_private NO SCROLL CURSOR FOR
    SELECT r.*,h.value AS head,p.value AS publication,logs.head::text AS "streamHead",s.value AS previous,s.owner_id IS NOT NULL AS "hasSource",s.sources,
      e.entry,e.writer_id AS writer,e.local_sequence::text AS seq,e.fingerprint
    FROM history_rows r LEFT JOIN LATERAL (
      SELECT x.*,count(*) OVER () AS sources FROM history_sources x WHERE
       (x.owner_id,x.kind,x.device_id,x.record_id)=(r.owner_id,r.kind,r.device_id,r.record_id)
       ORDER BY x.seed_id NULLS FIRST,x.source_id LIMIT 1
    ) s ON true
    LEFT JOIN log_streams l ON r.pending_id IS NOT NULL AND l.owner_id=r.owner_id AND l.scope='project'
      AND l.log_name='index' AND l.stream=coalesce(r.seed_id,r.device_id)
    LEFT JOIN log_entries e ON e.stream_id=l.id AND e.entry_id=r.pending_id AND e.local AND e.relay_sequence IS NULL
    LEFT JOIN history_rows h ON r.kind='sessions' AND (h.owner_id,h.kind,h.device_id,h.record_id)=(r.owner_id,'heads',r.device_id,r.record_id)
    LEFT JOIN history_rows p ON r.kind='sessions' AND (p.owner_id,p.kind,p.device_id,p.record_id)=(r.owner_id,'publications',r.device_id,r.record_id)
    LEFT JOIN log_streams logs ON r.kind='sessions' AND (logs.owner_id,logs.log_name,logs.stream,logs.scope)=(r.owner_id,'session',r.device_id,r.record_id)
    WHERE r.owner_id=$1 ORDER BY (r.kind IN ('heads','publications','workspace_sessions')) DESC,
    e.local_sequence NULLS FIRST,r.kind,r.device_id,r.record_id`,
    [ownerId],
  );
  const projections = new Map<string, { kind: string; pendingId: string; sequence: bigint }[]>();
  for (;;) {
    const { rows } = await tx.query<Row>("FETCH FORWARD 1000 FROM legacy_private");
    const page = [];
    for (const row of rows) {
      const entry = await privateRow(row, projections);
      if (entry) page.push(entry);
    }
    if (page.length) yield page;
    if (rows.length < 1000) break;
  }
  if (projections.size) throw new Error("Unresolved private session projections");
  await tx.exec("CLOSE legacy_private");
}

// Resolve references against one account and one snapshot at a time. An
// unpublished local edit must never supply an endpoint for published history.
export async function* privateReferences(tx: Transaction, ownerId: number) {
  type Snapshot = { published: boolean; kind: string; device_id: string; record_id: string; anchors: Json };
  await tx.query(
    `DECLARE legacy_private_refs NO SCROLL CURSOR FOR
    SELECT true AS published,kind,device_id,record_id,value->'anchors_json' AS anchors FROM history_sources
     WHERE owner_id=$1 AND kind IN ('sessions','workspaces') AND value IS NOT NULL AND value <> 'null'::jsonb
    UNION ALL
    SELECT false,kind,device_id,record_id,value->'anchors_json' FROM history_rows
     WHERE owner_id=$1 AND kind IN ('sessions','workspaces') AND value IS NOT NULL AND value <> 'null'::jsonb`,
    [ownerId],
  );
  for (;;) {
    const { rows } = await tx.query<Snapshot>("FETCH FORWARD 1000 FROM legacy_private_refs");
    if (rows.length) yield rows;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_private_refs");
}
