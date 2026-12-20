import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordSource } from "pstdio-db";
import { emptyRecord, type Store } from "pstdio-records";
import { recordId } from "../records/identity";

export const migrationRecords = async (source: LegacyRecordSource, projectId: string) => {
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

export const stageVersions = (store: Store, records: Awaited<ReturnType<typeof migrationRecords>>) => {
  const prefix = Number(store.meta().legacy?.versions ?? 0);
  if (prefix > records.length) throw new Error("Unexpected staged extension migrations");
  for (let offset = 0; offset < records.length; offset += 1000) {
    const puts = records.slice(offset, offset + 1000);
    const versions = offset + puts.length;
    if (offset >= prefix) store.commit({ puts, meta: { legacy: { ...store.meta().legacy, versions } } });
    else if (versions > prefix) throw new Error("Incomplete staged extension migrations");
    for (const record of puts)
      if (!isDeepStrictEqual(store.get(record.id), record))
        throw new Error("Staged extension migration verification failed");
  }
};
