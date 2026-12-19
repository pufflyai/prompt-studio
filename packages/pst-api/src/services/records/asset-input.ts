import type { createAssetTransferOperations } from "../asset-transfer-operations";
import type { SpaceAssetsInput } from "./assets";
import { ownerKey } from "./identity";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

export const createManagerAssetInput = (input: {
  owner: RecordsOwner;
  storageRoot: string;
  assertProject(owner: RecordsOwner): void;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  serial<T>(key: string, run: () => Promise<T>): Promise<T>;
  cleanupSerial<T>(key: string, run: () => Promise<T>): Promise<T>;
  operations: ReturnType<typeof createAssetTransferOperations>;
}): SpaceAssetsInput => {
  const { owner } = input;
  input.assertProject(owner);
  let admitted: Promise<SpaceHandle> | undefined;
  const space = () => {
    input.assertProject(owner);
    admitted ??= input.open(owner);
    return admitted;
  };
  const prefix = `${owner.projectId}\0${ownerKey(owner)}\0${owner.ownerId}\0`;
  return {
    owner,
    storageRoot: input.storageRoot,
    space,
    cleanupSpace: () => {
      admitted ??= input.open({ ...owner, signal: undefined });
      return admitted;
    },
    admitCleanup() {
      input.assertProject({ ...owner, signal: undefined });
      admitted ??= input.open({ ...owner, signal: undefined });
    },
    cleanupSerial: (key, action) => input.cleanupSerial(`${prefix}${key}`, action),
    transport: async () => (await space()).assets,
    operations: input.operations,
    serial: (key, action) => {
      input.assertProject(owner);
      return input.serial(`${prefix}${key}`, action);
    },
  };
};
