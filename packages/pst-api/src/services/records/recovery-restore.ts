import { join } from "node:path";
import { createStorageId, RecoveryPointError, type RestoreProjectInput } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { AssetReference } from "pst-api-contracts/extension-kernel";
import { type Change, readRecoverySnapshot, recoveryDifferences, valueChange } from "pstdio-records";
import { assetsIn } from "./asset-references";
import { authorChanges } from "./author";
import { recordId } from "./identity";
import { restoreRecoveryAssets } from "./recovery-assets";
import { readSlots, replaceForRestore } from "./recovery-files";
import type { SpaceHandle } from "./service";
import type { RecordsService } from "./types";

const restorePlan = (space: SpaceHandle, path: string, extensionId?: string) => {
  const { store, replica } = space;
  const owners = new Set<string>();
  const assets = new Map<string, AssetReference[]>();
  const changes: Change[] = [];
  for (const row of recoveryDifferences(store, path, (owner) => recordId(owner, createStorageId()), extensionId)) {
    const { id, kind, owner, value } = row;
    if (!store.schema[kind]) throw new RecoveryPointError("The saved data requires an unavailable record kind.");
    const { target } = row;
    const change =
      value === null
        ? { id, kind, del: true as const }
        : valueChange(target, kind, value, store.get(target), store.schema, (field) =>
            replica.textState(target, field),
          );
    if (!change) continue;
    const refs = assetsIn(value);
    if (refs.length) assets.set(owner, [...(assets.get(owner) ?? []), ...refs]);
    owners.add(owner);
    changes.push(change);
  }
  space.validateReferences(changes);
  return { extensions: [...owners].sort(), changes, assets };
};

export const restoreProjectPoint = async (input: {
  root?: string;
  projectId: string;
  storageRoot: string;
  target: RestoreProjectInput;
  records: RecordsService;
  space: SpaceHandle;
  write: (directory: string, capturedAt: string) => Promise<string | undefined>;
}) => {
  const { root, target, projectId, records, space, write } = input;
  const selected =
    root && readSlots(root).find((slot) => slot.hours === target.hours && slot.capturedAt === target.capturedAt);
  const stale = "This recovery point changed or is no longer available. Refresh the list.";
  if (!root || !selected) throw new RecoveryPointError(stale);
  const path = join(root, selected.directory, "project.db");
  const point = readRecoverySnapshot(path, projectId);
  if (point.capturedAt !== target.capturedAt) throw new RecoveryPointError(stale);
  const owner = target.extensionId && canonicalExtensionId(target.extensionId);
  const { store } = space;
  await store.durable();
  if (owner && (owner === "core" || (!point.owners.includes(owner) && !store.liveOwners().includes(owner))))
    throw new RecoveryPointError("This extension has no data in the current project or the selected point.");
  const version = store.changeCounter();
  const { extensions, changes, assets } = restorePlan(space, path, owner);
  await restoreRecoveryAssets(path, input.storageRoot, projectId, owner);
  if (changes.length) {
    for (const [ownerId, refs] of assets) await records.forAssetTransfers({ projectId, ownerId }).verifyComplete(refs);
    await replaceForRestore({
      root,
      selected,
      write,
      commit: async () => {
        if (version !== store.changeCounter())
          throw new RecoveryPointError("Project changed during restore. Try again.");
        authorChanges(space, changes, { conditional: true });
        await store.durable();
      },
    });
  }
  return { extensions, records: changes.length };
};
