import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordSource } from "pst-db";
import { coreOwnerId, projectInfoDocumentId } from "pst-sync/records";
import { checkLimits, emptyRecord, flatten, type Store } from "pstdio-records";
import { historyReferenceId, historyReferenceSchema } from "../core-records/history/references";
import { historyReferenceName } from "../personal-history/references";
import { recordId } from "../records/identity";
import { prefixRecords } from "./numbers";

const migrationRecords = async (source: LegacyRecordSource, projectId: string) => {
  const owners = new Map(
    source.owners.filter((o) => o.projectId === projectId).map((o) => [o.id, canonicalExtensionId(o.extensionId)]),
  );
  const versions = await source.versions(projectId);
  return versions.map(({ ownerId, version }) => {
    const owner = owners.get(ownerId);
    if (!owner) throw new Error("Missing extension migration owner");
    const record = emptyRecord(recordId("core", `migration:${owner}`), "core/migration");
    record.val = { owner, version };
    record.stamps = { "/owner": [0, "legacy"], "/version": [0, "legacy"] };
    return record;
  });
};

export const metadataRecords = async (source: LegacyRecordSource, projectId: string) => {
  const records = await migrationRecords(source, projectId);
  records.push(...(await prefixRecords(source, projectId)));
  const info = await source.projectInfo(projectId);
  if (info && Object.keys(info).length) {
    const record = emptyRecord(recordId("core", "project"), "core/project");
    record.val = info;
    for (const path of Object.keys(flatten(info))) record.stamps[path] = [0, "legacy"];
    checkLimits([record]);
    records.push(record);
  }
  const references = await source.historyReferences(projectId);
  const sharedDocuments = [];
  if (info)
    sharedDocuments.push({
      name: JSON.stringify([coreOwnerId, projectInfoDocumentId]),
      state: () => source.checkpointState(projectId, coreOwnerId, projectInfoDocumentId),
    });
  if (references)
    sharedDocuments.push({
      name: historyReferenceName,
      state: () => source.checkpointState(projectId, historyReferenceName, historyReferenceName),
    });
  return { metadata: records, references, sharedDocuments };
};
const referenceRecord = ({ key, value }: { key: string; value: string }) => {
  let pointer: unknown;
  try {
    pointer = JSON.parse(value);
  } catch {
    throw new Error("Invalid history reference encoding");
  }
  const parsed = historyReferenceSchema.safeParse(pointer);
  if (!parsed.success || JSON.stringify([parsed.data.type, parsed.data.id]) !== key)
    throw new Error("Invalid shared history reference");
  const record = emptyRecord(
    recordId("core", historyReferenceId(parsed.data.type, parsed.data.id)),
    "core/history-reference",
  );
  record.val = parsed.data;
  for (const path of Object.keys(flatten(record.val))) record.stamps[path] = [0, "legacy"];
  checkLimits([record]);
  return record;
};
export const stageMetadata = async (
  store: Store,
  records: Awaited<ReturnType<typeof metadataRecords>>["metadata"],
  references: Awaited<ReturnType<LegacyRecordSource["historyReferences"]>>,
) => {
  const prefix = Number(store.meta().legacy?.metadata ?? 0);
  let offset = 0;
  const stage = (puts: typeof records) => {
    const metadata = offset + puts.length;
    if (offset >= prefix) store.commit({ puts, meta: { legacy: { ...store.meta().legacy, metadata } } });
    else if (metadata > prefix) throw new Error("Incomplete staged core metadata");
    for (const record of puts)
      if (!isDeepStrictEqual(store.get(record.id), record)) throw new Error("Staged core metadata verification failed");
    offset = metadata;
  };
  for (let index = 0; index < records.length; index += 1000) stage(records.slice(index, index + 1000));
  if (references) for await (const page of references.pages()) stage(page.map(referenceRecord));
  if (prefix > offset) throw new Error("Unexpected staged core metadata");
};
