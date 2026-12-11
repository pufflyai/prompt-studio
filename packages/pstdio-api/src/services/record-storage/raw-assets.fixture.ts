import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, Replica } from "pstdio-records";
import { createRecordsAssetReferences } from "pstdio-records-sync";
import { createAssetTransferOperations } from "../asset-transfer-operations";
import type { SpaceAssetsInput } from "../records/assets";
import { LocalObservations } from "../records/local-observations";
import type { SpaceHandle } from "../records/service";
import type { RecordsOwner } from "../records/types";
import { createRawRecordAssetStore } from "./raw-assets";

export const rawAssetFixture = async (owner: RecordsOwner = { projectId: "project", ownerId: "example.files" }) => {
  const root = await mkdtemp(join(tmpdir(), "records-raw-assets-"));
  const path = join(root, "space.db");
  const operations = createAssetTransferOperations();
  const open = () => {
    const store = openStore({ path, schema: {} });
    const handle: SpaceHandle = {
      store,
      replica: new Replica({ store, device: "test", schema: {} }),
      key: "space",
      disposers: new Set(),
      local: new LocalObservations(),
      validateReferences() {},
    };
    return handle;
  };
  let handle = open();
  const input: SpaceAssetsInput = {
    owner,
    storageRoot: root,
    space: async () => handle,
    cleanupSpace: async () => handle,
    operations,
    serial: (_key, action) => action(),
  };
  const rawFor = (ownerId: string, signal?: AbortSignal) =>
    createRawRecordAssetStore(
      { ...input, owner: { ...owner, ownerId } },
      createRecordsAssetReferences(handle.store),
      signal,
    );
  return {
    root,
    path,
    input,
    rawFor,
    get raw() {
      return rawFor(owner.ownerId);
    },
    get references() {
      return createRecordsAssetReferences(handle.store);
    },
    async reopen() {
      await handle.store.durable();
      handle.store.close();
      handle = open();
    },
    async close() {
      await operations.close();
      await Promise.all([...handle.disposers].map((dispose) => dispose()));
      await handle.store.durable();
      handle.store.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};
