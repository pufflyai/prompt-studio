import type { Database } from "bun:sqlite";
import type { CommitBatch, StagedEntry } from "./types";

/** Fixed typed metadata/asset staging. User bytes and historical native bodies stay in their file owners. */
export const applyStages = (db: Database, batch: CommitBatch) => {
  for (const entry of batch.stagedAdd ?? [])
    db.query("INSERT OR REPLACE INTO staged VALUES (?, ?, ?, ?, ?)").run(
      entry.owner,
      entry.operation,
      JSON.stringify(
        entry.assets || entry.internal || entry.native
          ? { expected: entry.expected, assets: entry.assets, internal: entry.internal, native: entry.native }
          : entry.expected,
      ),
      entry.cancelled ?? null,
      entry.at ?? Date.now(),
    );
  for (const entry of batch.stagedRemove ?? [])
    db.query("DELETE FROM staged WHERE owner = ? AND operation = ?").run(entry.owner, entry.operation);
};

export const decodeStage = (row: Omit<StagedEntry, "expected"> & { expected: string }) => {
  const data = JSON.parse(row.expected);
  return {
    ...row,
    ...(Array.isArray(data)
      ? { expected: data as string[] }
      : (data as Pick<StagedEntry, "expected" | "assets" | "internal" | "native">)),
  };
};
