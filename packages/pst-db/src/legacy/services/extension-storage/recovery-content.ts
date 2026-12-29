import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { and, eq, like } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import { coreOwnerId, projectInfoDocumentId, readProjectInfo } from "pst-sync/records";
import { publishedExtensionsId } from "pst-sync-contracts";
import * as Y from "yjs";
import type { DbClient } from "../../../db/connection.pglite";
import { documents as storage_documents } from "../../../db/schemas/documents";
import { owners as storageOwners } from "../../../db/schemas/owners";
import {
  installed_extension_sources,
  project_extensions,
  owners as recordOwners,
  recovery_point_owners,
} from "../../../db/schemas.pg";
import { documentFilesFor } from "../../../services/extension-storage/document-files";
import type { RecoveryRecord } from "../../../services/extension-storage/recovery-edits";
import {
  type PreparedRecoveryBytes,
  prepareRecoveryBytes,
  type recoveryFilesFor,
} from "../../../services/extension-storage/recovery-files";
import { fileDocumentWhere, loadFileDocument } from "./document-file-persistence";
import { listProjectedRecords } from "./record-point-queries";
import { storageOwnerKey } from "./storage-owner-key";

type Reader = Pick<DbClient, "select" | "selectDistinct">;
type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

export interface RecoveryMetadata {
  texts: Record<string, string>;
  dataVersions: string[];
}
export interface RecoveryOwnerContent {
  extensionId: string;
  revision: number;
  file: PreparedRecoveryBytes;
  /** The owner has live records or text. A project without any gets no recovery point. */
  hasData: boolean;
}

// Compression runs off the main thread, so a large capture does not block other requests.
const compress = promisify(gzip);
const decompress = promisify(gunzip);
const encodeRecovery = async (value: RecoveryRecord[] | RecoveryMetadata) =>
  new Uint8Array(await compress(JSON.stringify(value)));
export const decodeRecovery = async <T extends RecoveryRecord[] | RecoveryMetadata>(bytes: Uint8Array) =>
  JSON.parse((await decompress(bytes)).toString()) as T;

const textPrefix = JSON.stringify(["text-file", ""]).slice(0, -3);

export const textFileIds = async (db: Reader, owner: StorageOwner) =>
  (
    await db
      .select({ id: storage_documents.key })
      .from(storage_documents)
      .where(and(eq(storage_documents.owner_id, storageOwnerKey(owner)), like(storage_documents.key, `${textPrefix}%`)))
  )
    .map((row) => (JSON.parse(row.id) as [string, string])[1])
    .sort();

/** Local data can predate first sync, even for an installed tool that is now disabled. */
const storedProjectExtensions = async (db: Reader, projectId: string) => {
  const saved = await db
    .selectDistinct({ id: storageOwners.extension_id })
    .from(project_extensions)
    .innerJoin(installed_extension_sources, eq(project_extensions.extension_ref, installed_extension_sources.id))
    .innerJoin(
      storageOwners,
      and(
        eq(storageOwners.project_id, projectId),
        eq(storageOwners.extension_id, installed_extension_sources.extension_id),
      ),
    )
    .innerJoin(storage_documents, eq(storage_documents.owner_id, storageOwners.id))
    .where(eq(project_extensions.project_id, projectId));
  return saved.map(({ id }) => id);
};

// A downloaded tool can have records here before it has an installed instance.
export const dataOwners = async (db: Reader, projectId: string, legacyOwners: readonly string[] = []) => {
  const document = await readDocument(db, { workbenchId: projectId, extensionId: coreOwnerId }, projectInfoDocumentId);
  const info = readProjectInfo(document);
  document.destroy();
  const extensions = new Set(await storedProjectExtensions(db, projectId));
  const internal = new Set([
    coreOwnerId,
    publishedExtensionsId,
    "pstdio.automations",
    "pstdio.local-history-owners",
    "pstdio.history-references",
  ]);
  // Older published tools may have only a selector and no announced owner yet.
  const published = await listProjectedRecords(db, { workbenchId: projectId, extensionId: publishedExtensionsId });
  const selected = published.map(({ recordId }) => recordId).filter((id) => !id.startsWith("package:"));
  for (const id of [...(info.dataOwners ?? []), ...selected]) {
    if (!internal.has(id) && !id.startsWith("[")) extensions.add(id);
  }
  if (!info.dataOwnerInventoryComplete) for (const id of legacyOwners) extensions.add(id);
  const saved = await db
    .selectDistinct({ id: storageOwners.extension_id })
    .from(storageOwners)
    .innerJoin(storage_documents, eq(storage_documents.owner_id, storageOwners.id))
    .where(eq(storageOwners.project_id, projectId));
  return saved
    .map(({ id }) => id)
    .filter((id) => extensions.has(id))
    .sort();
};

// A read-only load of one saved document, so it can join the capture transaction.
const readDocument = async (tx: Reader, owner: StorageOwner, documentId: string) => {
  const [saved] = await tx.select().from(storage_documents).where(fileDocumentWhere(owner, documentId));
  return saved ? (await loadFileDocument(documentFilesFor(tx), owner.workbenchId, saved)).document : new Y.Doc();
};

const readMetadata = async (tx: Transaction, owner: StorageOwner) => {
  const texts: Record<string, string> = {};
  for (const fileId of await textFileIds(tx, owner)) {
    const document = await readDocument(tx, owner, JSON.stringify(["text-file", fileId]));
    texts[fileId] = document.getText("content").toString();
    document.destroy();
  }
  const document = await readDocument(tx, owner, "records");
  const dataVersions = [...document.getMap("data-migrations").keys()].sort();
  document.destroy();
  return { texts, dataVersions };
};

/**
 * Reads the whole project in one transaction: every owner's live records at one owner revision,
 * its text documents and its migration markers. Locking the revision rows keeps commits out until
 * the transaction ends. An owner whose revision did not change reuses its saved records.
 */
export const readProjectContent = async (
  tx: Transaction,
  projectId: string,
  files: ReturnType<typeof recoveryFilesFor>,
  legacyOwners?: readonly string[],
) => {
  const revisions = new Map(
    (
      await tx
        .select({
          id: storageOwners.extension_id,
          revision: recordOwners.revision,
          live: recordOwners.live_count,
        })
        .from(recordOwners)
        .where(eq(storageOwners.project_id, projectId))
        .for("share")
    ).map((row) => [row.id, row]),
  );
  const content: RecoveryOwnerContent[] = [];
  for (const extensionId of await dataOwners(tx, projectId, legacyOwners)) {
    const owner = { workbenchId: projectId, extensionId };
    const revision = revisions.get(extensionId)?.revision ?? 0;
    const [previous] = await tx
      .select({
        hours: recovery_point_owners.hours,
        sha256: recovery_point_owners.sha256,
        bytes: recovery_point_owners.bytes,
      })
      .from(recovery_point_owners)
      .where(
        and(eq(recovery_point_owners.owner_id, storageOwnerKey(owner)), eq(recovery_point_owners.revision, revision)),
      )
      .limit(1);
    // A prior copy only saves encoding work. Its loss must not prevent saving
    // the authoritative live records, including an unselected owner during restore.
    const reusable = previous && (await files.read(projectId, previous.hours, previous).catch(() => undefined));
    const records =
      reusable?.records ??
      (await encodeRecovery(
        (
          await listProjectedRecords(tx, owner)
        ).map(({ recordId, value, asset, shared }) => ({
          recordId,
          value,
          asset,
          shared,
        })),
      ));
    const metadata = await readMetadata(tx, owner);
    const hasText = Object.values(metadata.texts).some((text) => text.length > 0);
    content.push({
      extensionId,
      revision,
      file: await prepareRecoveryBytes({ records, metadata: await encodeRecovery(metadata) }),
      hasData: hasText || (revisions.get(extensionId)?.live ?? 0) > 0,
    });
  }
  return content;
};
