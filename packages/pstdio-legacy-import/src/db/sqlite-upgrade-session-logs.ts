import type { Transaction } from "@electric-sql/pglite";
import { fingerprint, type Json, type StorageLogEntry } from "pst-sync-contracts";
import { validateEntry } from "../services/extension-storage/ordered-log-writes";

// These are projections of a session in the new store. Verify their source
// device and membership before folding them into that session.
export const checkSessionMarkers = async (tx: Transaction, ownerId: number) => {
  const result = await tx.query<{ kind: string }>(
    `SELECT m.kind FROM history_rows m
 LEFT JOIN history_rows r ON (r.owner_id,r.kind,r.device_id,r.record_id)=(m.owner_id,'sessions',m.device_id,m.record_id)
 WHERE m.owner_id=$1 AND m.kind IN ('heads','publications','workspace_sessions') AND (
 r.value IS NULL OR CASE WHEN m.kind='workspace_sessions' THEN
  m.value->>'workspace_id' IS DISTINCT FROM r.value->>'workspace_id'
  OR (m.value IS NOT NULL AND (
   m.value->>'id' IS DISTINCT FROM m.record_id OR m.value->>'session_id' IS DISTINCT FROM m.record_id
   OR m.value->'device'->>'id' IS DISTINCT FROM m.device_id
   OR m.value->'device'->>'ownerId' IS DISTINCT FROM r.value->'device'->>'ownerId'
   OR m.value->>'created_at' IS DISTINCT FROM r.value->>'created_at'
   OR NOT EXISTS (SELECT 1 FROM history_rows w WHERE (w.owner_id,w.kind,w.device_id,w.record_id)=
   (m.owner_id,'workspaces',m.device_id,m.value->>'workspace_id') AND w.value IS NOT NULL)))
 ELSE m.value->>'id' IS DISTINCT FROM m.record_id OR
 (m.kind='heads' AND m.value->>'format' IS NULL AND EXISTS (
 SELECT 1 FROM history_rows other WHERE other.owner_id=m.owner_id AND other.kind='sessions'
 AND other.record_id=m.record_id AND other.device_id<>m.device_id AND other.value IS NOT NULL)) END) LIMIT 1`,
    [ownerId],
  );
  if (result.rows[0]?.kind === "workspace_sessions") throw new Error("Private workspace membership mismatch");
  if (result.rows.length) throw new Error("Unresolved private session log marker");
  const orphan = await tx.query(
    `SELECT 1 FROM log_streams l WHERE l.owner_id=$1 AND l.log_name='session'
 AND (l.head>0 OR EXISTS (SELECT 1 FROM log_entries WHERE stream_id=l.id))
 AND NOT EXISTS (SELECT 1 FROM history_rows r WHERE (r.owner_id,r.kind,r.device_id,r.record_id)=(l.owner_id,'sessions',l.stream,l.scope)
 AND r.value IS NOT NULL) LIMIT 1`,
    [ownerId],
  );
  if (orphan.rows.length) throw new Error("Unresolved private session log");
};

type Address = { ownerId: number; session: string; device: string; head: number };
type Entry = {
  entry: Uint8Array;
  entry_id: string;
  writer_id: string;
  fingerprint: string;
  seq: string | null;
  idx: number | null;
  created: string;
};

export async function* receivedLog(
  tx: Transaction,
  address: Address,
  decode: (pointer: Uint8Array) => Promise<StorageLogEntry>,
) {
  const { ownerId, session, device, head } = address;
  const stream = await tx.query<{ id: string }>(
    `SELECT id::text FROM log_streams
 WHERE owner_id=$1 AND log_name='session' AND scope=$2 AND stream=$3 AND head=$4 AND complete_through=$4`,
    [ownerId, session, device, head],
  );
  if (!stream.rows.length || !Number.isSafeInteger(head) || head <= 0)
    throw new Error("Incomplete received session log");
  await tx.query(
    `DECLARE legacy_transcript NO SCROLL CURSOR FOR
 SELECT entry,entry_id,writer_id,fingerprint,relay_sequence::text AS seq,relay_index AS idx,created_at::text AS created
 FROM log_entries WHERE stream_id=$1 ORDER BY relay_sequence,relay_index`,
    [stream.rows[0]!.id],
  );
  let sequence = 0;
  let index = -1;
  for (;;) {
    const { rows } = await tx.query<Entry>("FETCH FORWARD 32 FROM legacy_transcript");
    for (const row of rows) {
      const current = Number(row.seq);
      if (
        !row.seq ||
        !Number.isSafeInteger(current) ||
        current < 1 ||
        current > head ||
        !((current === sequence + 1 && row.idx === 0) || (current === sequence && row.idx === index + 1))
      )
        throw new Error("Incomplete received session log");
      sequence = current;
      index = row.idx!;
      const entry = await decode(row.entry);
      validateEntry(entry);
      if (
        entry.id !== row.entry_id ||
        entry.writerId !== device ||
        row.writer_id !== device ||
        Date.parse(entry.createdAt) !== Number(row.created) ||
        (await fingerprint(entry as unknown as Json)) !== row.fingerprint
      )
        throw new Error("Received session log mismatch");
      yield { value: entry.value, pointer: row.entry };
    }
    if (rows.length < 32) break;
  }
  await tx.exec("CLOSE legacy_transcript");
  if (sequence !== head) throw new Error("Incomplete received session log");
}
