import type { Database } from "bun:sqlite";
import type { CommitBatch, PendingEntry, SaveAdmission } from "./types";

const pendingIds = (entries: PendingEntry[]) =>
  new Set(entries.flatMap(({ save }) => [save.id, ...(save.supersedes ?? [])]));

export const removedPendingIds = (previous: PendingEntry[], next: PendingEntry[]) => {
  const retained = pendingIds(next);
  return [...pendingIds(previous)].filter((id) => !retained.has(id));
};

const object = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

export const readAdmission = (detail: unknown) => {
  const admission = object(object(detail)?.admission);
  if (typeof admission?.fingerprint !== "string") return undefined;
  return structuredClone(admission) as unknown as SaveAdmission;
};

/** Local admission survives ordered result replacement; it is never part of the wire Save. */
export const writeOutcomes = (db: Database, input: NonNullable<CommitBatch["outcomes"]>) => {
  if (!input.length) return;
  const latest = new Map<string, (typeof input)[number]>();
  for (const entry of input) {
    latest.delete(entry.save);
    latest.set(entry.save, entry);
  }
  const previous = db.query<{ detail: string }, [string]>("SELECT detail FROM outcomes WHERE save = ?");
  const insert = db.query("INSERT OR REPLACE INTO outcomes (save, status, detail, at) VALUES (?, ?, ?, ?)");
  for (const entry of latest.values()) {
    const stored = previous.get(entry.save);
    const admission = stored ? readAdmission(JSON.parse(stored.detail)) : undefined;
    const detail = object(entry.detail);
    const next = admission && detail && !detail.admission ? { ...detail, admission } : entry.detail;
    insert.run(entry.save, entry.status, JSON.stringify(next), Date.now());
  }
  // Active admissions follow the pending queue's lifetime, not terminal history eviction.
  db.query(
    "DELETE FROM outcomes WHERE status <> 'authored' AND n < COALESCE((SELECT n FROM outcomes WHERE status <> 'authored' ORDER BY n DESC LIMIT 1 OFFSET 9999), 0)",
  ).run();
};
