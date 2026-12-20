import type { ChangeHead } from "pst-api-contracts";
import {
  highestSeen as highest,
  seenRecordId as recordId,
  seenPrincipal as seenOwnerId,
} from "../../services/core-records/seen";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { legacyStorage } from "../legacy-storage";

export { seenPrincipal as seenOwnerId } from "../../services/core-records/seen";

export const openSeenStore = async (deps: ExtensionsRouteDeps, projectId: string) => {
  return seenStoreFor(deps, projectId, seenOwnerId((await deps.accountService.status()).login));
};

export const seenStoreFor = async (
  deps: Pick<
    ExtensionsRouteDeps,
    "extensionStorageService" | "environmentService" | "extensionApiMode" | "resourceSeenRecords"
  >,
  projectId: string,
  principal: string,
) => {
  if (deps.extensionApiMode.storage === "records") {
    if (!deps.resourceSeenRecords) throw new Error("Records seen baselines are unavailable in this host");
    return deps.resourceSeenRecords.open({ projectId, principal });
  }
  const owner = { workbenchId: projectId, extensionId: principal };
  const { records } = await legacyStorage(deps).open({ owner });
  return {
    principal,
    async query(heads: (ChangeHead & { provider: string })[]) {
      const rows = await records.readMany(heads.map((head) => recordId(head, head.provider)));
      const seen = new Map(rows.map((row) => [row.recordId, highest(row.value)]));
      return heads.map(({ resource, stamp, provider }) => {
        const previous = seen.get(recordId({ resource, stamp }, provider));
        return { resource, stamp, changedSinceSeen: previous !== undefined && BigInt(stamp.revision) > previous };
      });
    },
    async acknowledge(head: ChangeHead, provider: string) {
      const id = recordId(head, provider);
      const { environmentId } = await deps.environmentService.get();
      await records.transaction(async (locked) => {
        const row = await locked.read(id);
        const previous = highest(row.value);
        if (previous !== undefined && previous >= BigInt(head.stamp.revision)) return;
        // One scalar per device preserves concurrent acknowledgements in the record merge.
        await locked.commit({
          operationId: crypto.randomUUID(),
          edits: [
            {
              recordId: id,
              set: { [`/${environmentId}`]: head.stamp.revision },
            },
          ],
        });
      });
    },
  };
};
