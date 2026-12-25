import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, JsonValue } from "@pstdio/sdk/extensions";
import type { CanvasDefinition } from "./canvas-model";
import { object, readLayout, updateLayout } from "./layout";
import { migrateLayouts } from "./layout-migration";

const recordId = (storage: ExtensionStorageApi, canvas: CanvasDefinition) =>
  projectRecordId(storage.records.projectId, `layout:${canvas.id}`);
const field = (key: string) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
// Only frame positions are shared with the project. The camera and frame themes stay on each device
// (see view-state.ts); old records may still hold them, and they are ignored.
export const loadLayout = async (storage: ExtensionStorageApi, canvas: CanvasDefinition) => {
  await migrateLayouts(storage);
  const record = await storage.records.get(recordId(storage, canvas));
  // A device can supply an older canvas after the migration marker. Use its
  // positions as defaults until ordinary field edits arrive for those frames.
  const value = { ...object(record?.value.$legacyMap), ...record?.value };
  const positions = Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key.startsWith("position:"))
      .map(([key, position]) => [key.slice(9), position]),
  );
  const layout = readLayout({ version: 1, positions: { ...object(value.positions), ...positions } }, canvas.items);
  return { version: layout.version, positions: layout.positions };
};
export const saveLayout = async (storage: ExtensionStorageApi, canvas: CanvasDefinition, change: unknown) => {
  await migrateLayouts(storage);
  const positions = object(object(change).positions);
  const next = updateLayout(readLayout(null, canvas.items), { positions }, canvas.items);
  const moved = canvas.items.filter((item) => Object.hasOwn(positions, item.id));
  // A change without frame positions writes nothing, so it never starts a sync.
  if (!moved.length) return loadLayout(storage, canvas);
  const set: Record<string, JsonValue> = { "/version": 1 };
  for (const item of moved) set[field(`position:${item.id}`)] = { ...next.positions[item.id] };
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ kind: "layout", id: recordId(storage, canvas), set }],
  });
  if (result.state === "refused") throw new Error("The canvas layout changed. Reload before saving.");
  return loadLayout(storage, canvas);
};
