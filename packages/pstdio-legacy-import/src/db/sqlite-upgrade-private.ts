import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@electric-sql/pglite";
import { fingerprint, type Json, type StorageLogEntry } from "pstdio-sync-contracts";
import { decodeLogValue } from "../services/extension-storage/ordered-log-sql";
import { validateEntry } from "../services/extension-storage/ordered-log-writes";
import type { storage_personal_history } from "./schemas/storage-personal-history";
import type { LegacyRecordOwner } from "./sqlite-upgrade-records";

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
     SELECT history_migrated AS migrated,(SELECT count(*)::int FROM history_rows WHERE owner_id=$1) AS count FROM owners WHERE id=$1`,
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

export async function* privatePages(tx: Transaction, ownerId: number) {
  const orphan = await tx.query(
    `SELECT 1 FROM history_sources s WHERE owner_id=$1 AND NOT EXISTS
    (SELECT 1 FROM history_rows r WHERE (r.owner_id,r.kind,r.device_id,r.record_id)=(s.owner_id,s.kind,s.device_id,s.record_id)) LIMIT 1`,
    [ownerId],
  );
  if (orphan.rows.length) throw new Error("Unresolved private history source");
  await tx.query(
    `DECLARE legacy_private NO SCROLL CURSOR FOR
    SELECT r.*,s.value AS previous,s.owner_id IS NOT NULL AS "hasSource",s.sources,
      e.entry,e.writer_id AS writer,e.local_sequence::text AS seq,e.fingerprint
    FROM history_rows r LEFT JOIN LATERAL (
      SELECT x.*,count(*) OVER () AS sources FROM history_sources x WHERE
       (x.owner_id,x.kind,x.device_id,x.record_id)=(r.owner_id,r.kind,r.device_id,r.record_id)
       ORDER BY x.seed_id NULLS FIRST,x.source_id LIMIT 1
    ) s ON true
    LEFT JOIN log_streams l ON r.pending_id IS NOT NULL AND l.owner_id=r.owner_id AND l.scope='project'
      AND l.log_name='index' AND l.stream=coalesce(r.seed_id,r.device_id)
    LEFT JOIN log_entries e ON e.stream_id=l.id AND e.entry_id=r.pending_id AND e.local AND e.relay_sequence IS NULL
    WHERE r.owner_id=$1 ORDER BY e.local_sequence NULLS FIRST,r.kind,r.device_id,r.record_id`,
    [ownerId],
  );
  for (;;) {
    const { rows } = await tx.query<Row>("FETCH FORWARD 1000 FROM legacy_private");
    const page = [];
    for (const row of rows) {
      if (
        Number(row.sources) > 1 ||
        (!row.pending_id && (!row.hasSource || !isDeepStrictEqual(row.previous, row.value)))
      )
        throw new Error("Ambiguous private history sources");
      await verifyPending(row);
      page.push({
        kind: row.kind,
        deviceId: row.device_id,
        id: row.record_id,
        value: row.value,
        hasSource: row.hasSource,
        previous: row.previous,
        pendingId: row.pending_id,
      });
    }
    if (page.length) yield page;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_private");
}
