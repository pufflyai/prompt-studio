import type { Transaction } from "@electric-sql/pglite";
import { parsePersonalPositions } from "../services/extension-storage/personal-history-source";
import { privateIdentity } from "./sqlite-upgrade-private";
import type { LegacyRecordOwner } from "./sqlite-upgrade-records";

const incomplete = () => new Error("Incomplete legacy relay conversion: private history");

// Projected index entries are covered by privatePages. Other append streams
// require independent verification before their source tables can be retired.
export const checkPrivateCoverage = async (tx: Transaction, owners: LegacyRecordOwner[]) => {
  const known = new Set(
    owners.filter((owner) => privateIdentity(owner)?.version === "pstdio.personal-history.logs-v2").map((o) => o.id),
  );
  const sources = await tx.query<{ owner_id: number }>(`
    SELECT owner_id FROM history_rows UNION SELECT owner_id FROM history_sources UNION SELECT owner_id FROM log_streams`);
  if (sources.rows.some((row) => !known.has(row.owner_id))) throw incomplete();
  const invalid = await tx.query(
    `SELECT 1 FROM log_streams WHERE log_name<>'index' OR scope<>'project' OR stream='' LIMIT 1`,
  );
  if (invalid.rows.length) throw incomplete();
  // An append and the materialized history update are separate transactions.
  // Never authorize an import that would omit an unprojected pending append.
  const missing = await tx.query(`SELECT 1 FROM log_entries e JOIN log_streams l ON e.stream_id=l.id
    WHERE e.writer_id<>l.stream OR (e.relay_sequence IS NULL AND (NOT e.local OR NOT EXISTS (
      SELECT 1 FROM history_rows r WHERE r.owner_id=l.owner_id AND r.pending_id=e.entry_id
      AND coalesce(r.seed_id,r.device_id)=l.stream))) LIMIT 1`);
  if (missing.rows.length) throw incomplete();
};

export const privateCursors = async (tx: Transaction, ownerId: number) => {
  const { rows } = await tx.query<{ history_cursor: string | null }>("SELECT history_cursor FROM owners WHERE id=$1", [
    ownerId,
  ]);
  const positions = parsePersonalPositions(rows[0]?.history_cursor);
  const sources = await tx.query<{ writer: string; seq: string; invalid: boolean }>(
    `
    SELECT source_id AS writer,max(sequence)::text AS seq,bool_or(
      source_id<>coalesce(seed_id,device_id) OR sequence<1 OR entry_index<0
    ) AS invalid FROM history_sources WHERE owner_id=$1 GROUP BY source_id`,
    [ownerId],
  );
  // The projection retains each writer's latest contribution, including
  // tombstones. An advanced cursor must have a witness at that exact position.
  const unverified = new Set([...positions].filter(([, at]) => at > 0).map(([writer]) => writer));
  for (const { writer, seq, invalid } of sources.rows) {
    if (invalid || !writer || Number(seq) !== positions.get(writer)) throw incomplete();
    unverified.delete(writer);
  }
  if (unverified.size) throw incomplete();
  const streams = await tx.query<{ stream: string; head: string; last: string }>(
    `
    SELECT l.stream,l.head::text,coalesce(max(e.relay_sequence),0)::text AS last
    FROM log_streams l LEFT JOIN log_entries e ON e.stream_id=l.id
    WHERE l.owner_id=$1 AND l.log_name='index' GROUP BY l.id`,
    [ownerId],
  );
  for (const { stream, head, last } of streams.rows) {
    const after = positions.get(stream) ?? 0;
    if (Number(head) > after || Number(last) > after) throw incomplete();
  }
  return [...positions.keys()].sort().map((writer) => [writer, positions.get(writer)!] as const);
};
