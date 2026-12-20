import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordSource } from "pstdio-db";
import { checkLimits, emptyRecord, flatten, type Store } from "pstdio-records";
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
  return records;
};
export const stageMetadata = (store: Store, records: Awaited<ReturnType<typeof metadataRecords>>) => {
  const prefix = Number(store.meta().legacy?.metadata ?? 0);
  if (prefix > records.length) throw new Error("Unexpected staged core metadata");
  for (let offset = 0; offset < records.length; offset += 1000) {
    const puts = records.slice(offset, offset + 1000);
    const metadata = offset + puts.length;
    if (offset >= prefix) store.commit({ puts, meta: { legacy: { ...store.meta().legacy, metadata } } });
    else if (metadata > prefix) throw new Error("Incomplete staged core metadata");
    for (const record of puts)
      if (!isDeepStrictEqual(store.get(record.id), record)) throw new Error("Staged core metadata verification failed");
  }
};
