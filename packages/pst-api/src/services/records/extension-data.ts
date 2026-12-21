import { historicalExtensionId } from "pst-api-contracts/extension-host";
import { createAssetBytesStorage } from "pst-storage";
import { type Change, joinPath } from "pstdio-records";
import type { createAssetTransferOperations } from "../asset-transfer-operations";
import type { createAssetTransferService } from "../asset-transfer-service";
import { numberId, numberRecordId, parseNumber } from "../core-records/resource-numbers/model";
import { cipherAssetByteOwner, internalAssetByteOwner } from "../record-storage/asset-identity";
import { authorChanges } from "./author";
import { operationId, recordId } from "./identity";
import type { SpaceHandle } from "./service";
import { awaitsRelay } from "./space-file";
import type { RecordsOwner } from "./types";

// A public number points back to its own record. Retire that association in
// the deletion save while keeping the prefix floor and allocation history.
// Every other cross-owner reference must still block the entire operation.
function retireNumbers(
  store: SpaceHandle["store"],
  owner: string,
  item: { id: string; kind: string },
  changes: Change[],
) {
  if (!store.hasForeignReference(item.id, owner)) return;
  let after: [string, string, string] | undefined;
  do {
    const page = store.referencePage({ id: item.id, dir: "in", limit: 200, after });
    for (const { src, role } of page.rows) {
      if (src.startsWith(`${owner}:`)) continue;
      const row = store.get(src);
      if (role !== "resource" || row?.kind !== "core/resource-number") {
        throw new Error("Other records still reference this extension. Remove the links first.");
      }
      const number = parseNumber(row.val);
      if (
        number.extensionId !== owner ||
        item.id !== recordId(owner, numberRecordId(number)) ||
        item.kind !== `${owner}/${number.recordKind}` ||
        src !== recordId("core", numberId(owner, number.resourceKind, number.resourceId))
      ) {
        throw new Error("Invalid resource number reference");
      }
      changes.push({
        id: src,
        kind: row.kind,
        set: { "/removed": true },
        unset: [joinPath("links", `resource:${item.id}`)],
      });
    }
    after = page.next ?? undefined;
  } while (after);
}

export const createExtensionRecordData = (input: {
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  exists(owner: RecordsOwner): boolean;
}) => ({
  async has(owner: RecordsOwner) {
    if (!input.exists(owner)) return false;
    const { store } = await input.open(owner);
    await store.durable();
    return store.hasOwnerData(owner.ownerId);
  },
  async clear(owner: RecordsOwner, check: () => void) {
    if (!input.exists(owner)) return;
    const handle = await input.open(owner);
    const { store } = handle;
    await store.durable();
    check();
    const meta = store.meta();
    if (
      owner.ownerId === "core" ||
      owner.space ||
      handle.connection ||
      !handle.replica.orderer?.immediate ||
      meta.manifest ||
      meta.relayStateId ||
      awaitsRelay(meta) ||
      store.hasPendingSaves()
    )
      throw new Error("Cannot erase an extension from a synchronized project or one with pending edits.");
    const { ownerId } = owner;
    const changes: Change[] = [];
    for (const { id, kind } of store.ownerItems(ownerId)) {
      retireNumbers(store, ownerId, { id, kind }, changes);
      changes.push({ id, kind, del: true });
    }
    const migration = store.get(recordId("core", `migration:${ownerId}`));
    if (migration && !migration.vdeleted) changes.push({ id: migration.id, kind: migration.kind, del: true });
    if (changes.length) {
      authorChanges(handle, changes, { conditional: true });
      await store.durable();
    }
    check();
    const receipt =
      migration && !migration.vdeleted
        ? operationId(handle.replica.device, "core", `migration:${ownerId}:${migration.val.version}`)
        : undefined;
    store.forgetLocalOwner(ownerId, receipt);
  },
});

export const createExtensionAssetRetirement = (
  root: string,
  operations: ReturnType<typeof createAssetTransferOperations>,
) => {
  const bytes = createAssetBytesStorage(root, historicalExtensionId);
  return {
    purgeOwner: (owner, clear, finish) =>
      operations.retire(owner, async () => {
        if (await clear()) {
          const scope = { projectId: owner.workbenchId, ownerId: owner.extensionId };
          for (const target of [
            owner,
            cipherAssetByteOwner(scope),
            internalAssetByteOwner(scope),
            internalAssetByteOwner(scope, "cipher"),
          ])
            await bytes.purgeOwner(target);
        }
        await finish?.();
      }),
  } satisfies Pick<ReturnType<typeof createAssetTransferService>, "purgeOwner">;
};
