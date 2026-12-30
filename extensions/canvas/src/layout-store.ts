import type { ExtensionStorageApi, JsonValue } from "@pstdio/sdk/extensions";
import type { CanvasDefinition } from "./canvas-model";
import { object, readLayout, updateLayout } from "./layout";
import { migrateLayouts } from "./layout-migration";

export const layoutRecordId = (storage: ExtensionStorageApi, canvas: CanvasDefinition) =>
  storage.records.id(`layout:${canvas.id}`);
const field = (key: string) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
// Only frame positions are shared with the project. The camera and frame themes stay on each device
// (see view-state.ts); old records may still hold them, and they are ignored.
export const loadLayout = async (storage: ExtensionStorageApi, canvas: CanvasDefinition) => {
  await migrateLayouts(storage);
  const record = await storage.records.read(layoutRecordId(storage, canvas));
  const value = object(record.value);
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
  await storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: layoutRecordId(storage, canvas), set }],
  });
  return loadLayout(storage, canvas);
};
