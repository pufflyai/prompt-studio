import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";

const names = "parameter-version-names";
export const canvasKinds = {
  layout: { upgrade: { prefix: "layout:" } },
  [names]: { text: ["/value"] },
  "parameter-versions": {},
};

async function nameSlot({ records }: ExtensionStorageApi, path: string) {
  const key = projectCollectionItemId(records.projectId, names, path);
  const deletion = await records.deletion(key);
  if (deletion === "pending") throw new Error("Wait for the parameter version deletion to sync.");
  return deletion === "deleted" ? `version-name:${path}` : key;
}

export async function versionName(storage: ExtensionStorageApi, path: string) {
  const row = await storage.records.get(await nameSlot(storage, path));
  return typeof row?.value.value === "string" && row.value.value ? row.value.value : undefined;
}

export async function saveVersionName(storage: ExtensionStorageApi, path: string, name?: string) {
  const id = await nameSlot(storage, path);
  const current = await storage.records.get(id);
  if (!current && name === undefined) return;
  // A filename can be reused. Clear its label without permanently deleting the slot.
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    observed: current?.at,
    conditional: true,
    localGuards: [{ id, at: current?.at ?? null }],
    edits: [{ kind: names, id, replace: { value: name ?? "" } }],
  });
  if (result.state === "refused") throw new Error("The parameter version changed. Reload before saving.");
}
