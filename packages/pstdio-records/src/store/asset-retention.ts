import type { Database } from "bun:sqlite";
import type { Save } from "../core/types";
import type { InternalAssetMetadata, StoredAssetIdentity } from "./asset-metadata-types";
import type { DocumentStorage } from "./document-storage";
import { localRecoveryDrafts } from "./local-recovery";
import type { StagedEntry } from "./types";

/** Fixed-purpose asset consumers; this does not expose a generic metadata scan. */
export function* retainedAssetDrafts(db: Database, documents: DocumentStorage) {
  yield* localRecoveryDrafts(db, documents);
  const rows = db.query<{ detail: string }, []>(
    "SELECT detail FROM outcomes WHERE json_type(detail, '$.save') = 'object' ORDER BY n",
  );
  for (const row of rows.iterate()) yield (documents.loadDetail(row.detail) as { save: Save }).save;
}

export function* retainedAssetStages(db: Database) {
  const rows = db.query<{ owner: string; expected: string }, []>(
    "SELECT owner, expected FROM staged WHERE json_type(expected, '$.assets') = 'array' AND json_type(expected, '$.internal') IS NULL ORDER BY owner, operation",
  );
  for (const row of rows.iterate())
    yield { ownerId: row.owner, assets: (JSON.parse(row.expected) as { assets: StoredAssetIdentity[] }).assets };
  const receipts = db.query<{ save: string; detail: string }, []>(
    "SELECT save, detail FROM outcomes WHERE status IN ('asset-complete', 'asset-cancelled') ORDER BY n",
  );
  for (const row of receipts.iterate()) {
    const owner = /^asset:([^:]+):/.exec(row.save)?.[1];
    if (!owner) throw new Error("Invalid asset completion identity");
    yield { ownerId: owner, assets: [(JSON.parse(row.detail) as { asset: StoredAssetIdentity }).asset] };
  }
}

/** The staged primary key bounds each typed namespace page to 200 rows. */
export const assetMetadataPage = (
  db: Database,
  type: InternalAssetMetadata["type"],
  after: [string, string] = ["", ""],
) => {
  const prefix = `${JSON.stringify(["records-internal", type]).slice(0, -1)},`;
  const rows = db
    .query<{ owner: string; operation: string; expected: string }, [string, string, string, string]>(
      "SELECT owner, operation, expected FROM staged WHERE owner >= ? AND owner < ? AND (owner, operation) > (?, ?) ORDER BY owner, operation LIMIT 200",
    )
    .all(prefix, `${prefix}\uffff`, after[0], after[1]);
  return rows.map((row) => {
    const data = JSON.parse(row.expected) as Pick<StagedEntry, "internal">;
    if (!data.internal || data.internal.type !== type) throw new Error("Invalid typed asset metadata");
    return { owner: row.owner, operation: row.operation, internal: data.internal };
  });
};
