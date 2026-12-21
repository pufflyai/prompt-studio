import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@electric-sql/pglite";
import { resourceActivityOwnerId } from "pst-api-contracts";
import { orderedBody, verifyOrderedOperation, verifyOrderedRecord } from "pst-sync/records";
import { readFileDocumentState } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import {
  type CanonicalRecordRow,
  canonicalRecordFromRow,
  isCompactedCanonicalMeta,
} from "../services/extension-storage/ordered-record-row";
import { decodeOrderedJson } from "../services/extension-storage/ordered-sql";
import { decodeProjectionValue } from "../services/extension-storage/record-projection-codec";
import type { recoveryFilesFor } from "../services/extension-storage/recovery-files";
import { createRetainedReader } from "../services/extension-storage/retained-pages";
import {
  canonicalRetainedRecord,
  type RetainedRecord,
  validateRetainedRecord,
} from "../services/extension-storage/retained-records";
import type { documents } from "./schemas/documents";
import { legacyBoards, legacyViewPages } from "./sqlite-upgrade-boards";
import { claimOwner, legacyHistoryClaims } from "./sqlite-upgrade-claims";
import { checkRelayCoverage } from "./sqlite-upgrade-coverage";
import { legacyDocumentGroups, legacyDocumentPages, legacyFields } from "./sqlite-upgrade-documents";
import type { readSqliteUpgradeInventory } from "./sqlite-upgrade-inventory";
import { legacyAddresses, legacyLinks } from "./sqlite-upgrade-links";
import { checkpointState, legacyHistoryReferences, legacyProjectInfo, legacyVersions } from "./sqlite-upgrade-metadata";
import { legacyNumberProjects, legacyNumbers, legacyPrefixes } from "./sqlite-upgrade-numbers";
import { privateGroups, privateIdentity, privatePages, privateReferences } from "./sqlite-upgrade-private";
import { privateCursors, privateTranscriptHeads } from "./sqlite-upgrade-private-cursors";
import { legacyProjections } from "./sqlite-upgrade-projections";
import { seenIdentity, seenPrefix } from "./sqlite-upgrade-seen";
import { receivedLog } from "./sqlite-upgrade-session-logs";
import { legacySkillGroups, legacySkillPages } from "./sqlite-upgrade-skills";
import { legacyTransfers } from "./sqlite-upgrade-transfers";

type Inventory = Awaited<ReturnType<typeof readSqliteUpgradeInventory>>;
export type LegacyRecordOwner = Inventory["owners"][number];
interface Envelope {
  owner_id: number;
  operation_id: string;
  fingerprint: string;
  envelope: Uint8Array;
}
type Files = ReturnType<typeof documentFilesFor>;
type Row = CanonicalRecordRow & { owner_id: number; asset: CanonicalRecordRow["value"] };
const retained = async (tx: Transaction, files: Files, projectId: string, row: Row) => {
  const reader = createRetainedReader<RetainedRecord>("tombstones", async <V>(key: string) => {
    const {
      rows: [marker],
    } = await tx.query<typeof documents.$inferSelect>(
      "SELECT * FROM documents WHERE owner_id=$1 AND key=$2 AND kind='local'",
      [row.owner_id, key],
    );
    if (!marker) return;
    const bytes = await readFileDocumentState(files, projectId, marker);
    return { value: decodeOrderedJson<V>(bytes) };
  });
  const saved = await reader.get(row.record_id);
  if (!saved) throw new Error("Missing retained legacy tombstone");
  return canonicalRetainedRecord(row, await validateRetainedRecord(row.record_id, saved));
};
const decodeRow = async (tx: Transaction, files: Files, projectId: string, row: Row) => {
  const canonical =
    row.base === null && isCompactedCanonicalMeta(row.meta)
      ? await retained(tx, files, projectId, row)
      : canonicalRecordFromRow(row);
  if (canonical) {
    if (canonical.recordId !== row.record_id) throw new Error("Legacy canonical identity mismatch");
    await verifyOrderedRecord(canonical);
  }
  const sources = decodeProjectionValue(row.native_sources as Row["value"]);
  const bound = canonical && !canonical.deleted ? orderedBody(canonical).nativeSources : {};
  const shared = decodeProjectionValue(row.shared as Row["value"]);
  if (!row.deleted && !isDeepStrictEqual(sources, bound))
    throw new Error("Legacy record requires additional channel conversion");
  const native =
    canonical && !row.deleted && Object.keys(bound).length
      ? await legacyFields(tx, files, projectId, row.owner_id, canonical)
      : undefined;
  return {
    native,
    ownerId: row.owner_id,
    recordId: row.record_id,
    canonical,
    deleted: row.deleted,
    shared,
    value: decodeProjectionValue(row.value),
    asset: decodeProjectionValue(row.asset),
  };
};

type Subset = "numbers" | "extensions" | "activity" | { seen: number };
const recordFilter = (projectId: string, subset?: Subset) => {
  if (typeof subset === "object") return { filter: "AND o.id=$2", args: [projectId, subset.seen] };
  if (subset === "extensions")
    return {
      filter: "AND o.extension_id<>'pstdio' AND o.extension_id<>$2 AND NOT starts_with(o.extension_id,$3)",
      args: [projectId, resourceActivityOwnerId, seenPrefix],
    };
  if (subset === "activity") return { filter: "AND o.extension_id=$2", args: [projectId, resourceActivityOwnerId] };
  return { filter: subset === "numbers" ? "AND o.extension_id='pstdio'" : "", args: [projectId] };
};

export const legacyRecordSource = (
  tx: Transaction,
  inventory: Inventory,
  files: Files,
  recovery: ReturnType<typeof recoveryFilesFor>,
) => ({
  // stageLegacyHistory has already verified the device-local schedule claims,
  // archive and latest cursors in this transaction. Never publish them to peers.
  seenOwners: inventory.owners.flatMap((owner) => seenIdentity(owner) ?? []),
  owners: inventory.owners.filter((o) => {
    if (privateIdentity(o) || seenIdentity(o)) return false;
    if (o.extensionId === claimOwner) return false;
    if (o.extensionId !== "pstdio.automation-runs") return true;
    if (o.links) throw new Error("Unsupported automation history links");
    return false;
  }),
  privateGroups: (device: string) => privateGroups(tx, inventory.owners, device),
  receivedLog: (address: Parameters<typeof receivedLog>[1], decode: Parameters<typeof receivedLog>[2]) =>
    receivedLog(tx, address, decode),
  privateTranscriptHeads: (ownerId: number) => privateTranscriptHeads(tx, ownerId),
  privateCursors: (ownerId: number) => privateCursors(tx, ownerId),
  privatePages: (ownerId: number) => privatePages(tx, ownerId),
  privateReferences: (ownerId: number) => privateReferences(tx, ownerId),
  historyClaims: () => legacyHistoryClaims(tx, files, inventory.owners),
  checkRelayCoverage: () => checkRelayCoverage(tx, inventory, recovery, files),
  addresses: (projectId: string) => legacyAddresses(tx, projectId),
  links: (projectId: string) => legacyLinks(tx, projectId),
  async fieldCount(projectId: string) {
    const { rows } = await tx.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM documents d JOIN owners o ON o.id=d.owner_id
      WHERE o.project_id=$1 AND d.kind='local' AND d.key LIKE '["ordered-native-field",%'`,
      [projectId],
    );
    return rows[0]!.count;
  },
  projections: (projectId: string) => legacyProjections(tx, files, projectId),
  projectionDigest: inventory.tables.find((t) => t.name === "file_projections"),
  projectDigest: inventory.tables.find((t) => t.name === "projects"),
  documentGroups: (projectId: string) => legacyDocumentGroups(tx, projectId),
  documentPages: (projectId: string, ownerId: number) => legacyDocumentPages(tx, files, projectId, ownerId),
  numberDigest: inventory.tables.find((t) => t.name === "resource_numbers"),
  numberProjects: () => legacyNumberProjects(tx),
  prefixes: (projectId: string) => legacyPrefixes(tx, projectId),
  numbers: (projectId: string, rows: LegacyRecordRow[]) => legacyNumbers(tx, projectId, rows),
  skillGroups: () => legacySkillGroups(tx),
  skillPages: (projectId: string) => legacySkillPages(tx, projectId),
  skillDigest: inventory.tables.filter((t) => t.name === "skills" || t.name === "files"),
  boardDigest: inventory.tables.find((t) => t.name === "board_views"),
  boards: () => legacyBoards(tx),
  viewPages: (board: Parameters<typeof legacyViewPages>[1]) => legacyViewPages(tx, board),
  transfers: (projectId: string) => legacyTransfers(tx, projectId),
  checkpointState: (projectId: string, extensionId: string, key: string) =>
    checkpointState(tx, files, projectId, extensionId, key),
  historyReferences: (projectId: string) => legacyHistoryReferences(tx, files, projectId),
  projectInfo: (projectId: string) => legacyProjectInfo(tx, files, projectId),
  versions: (projectId: string) => legacyVersions(tx, files, projectId),
  async *operations(projectId: string, seen?: number) {
    await tx.query(
      `DECLARE legacy_ops NO SCROLL CURSOR FOR
      SELECT op.owner_id,op.operation_id,op.fingerprint,op.envelope
      FROM operations op JOIN owners o ON op.owner_id=o.id
      WHERE o.project_id=$1 AND op.envelope IS NOT NULL AND op.settled_epoch IS NULL
      AND ${seen !== undefined ? "o.id=$2" : "NOT starts_with(o.extension_id,$2)"} ORDER BY op.local_sequence`,
      [projectId, seen ?? seenPrefix],
    );
    for (;;) {
      const { rows } = await tx.query<Envelope>("FETCH FORWARD 32 FROM legacy_ops");
      for (const row of rows) {
        const operation = await verifyOrderedOperation(decodeOrderedJson(row.envelope));
        if (operation.operationId !== row.operation_id || operation.fingerprint !== row.fingerprint)
          throw new Error("Legacy pending operation identity mismatch");
        yield { ownerId: row.owner_id, operation };
      }
      if (rows.length < 32) break;
    }
    await tx.exec("CLOSE legacy_ops");
  },
  async *pages(projectId: string, subset?: Subset) {
    const { filter, args } = recordFilter(projectId, subset);
    await tx.query(
      `DECLARE legacy_rows NO SCROLL CURSOR FOR
      SELECT r.owner_id,r.record_id,r.deleted,r.value,r.asset,r.shared,r.native_sources,r.record_lifetime,r.meta,r.base
      FROM records r JOIN owners o ON r.owner_id=o.id
      WHERE o.project_id=$1 AND o.extension_id<>'pstdio.automation-runs'
        ${filter} ORDER BY r.owner_id,r.record_id`,
      args,
    );
    for (;;) {
      const { rows } = await tx.query<Row>("FETCH FORWARD 1000 FROM legacy_rows");
      if (rows.length) {
        const page = [];
        for (const row of rows) page.push(await decodeRow(tx, files, projectId, row));
        yield page;
      }
      if (rows.length < 1000) break;
    }
    await tx.exec("CLOSE legacy_rows");
  },
});
export type LegacyRecordSource = ReturnType<typeof legacyRecordSource>;
export type LegacyRecordRow = Awaited<ReturnType<typeof decodeRow>>;
