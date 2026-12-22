import type { ExtensionStorageApi, JsonObject } from "@pstdio/sdk/extensions";
import type { ScribbleDocument } from "./apps/scribble-data";
import { assertSaved, labKey } from "./lab-records";

export const scribblePageFields = (
  document: ScribbleDocument,
  position: string,
  content: string,
  favorite: boolean,
) => ({
  ...document,
  sections: document.sections.map((section) => ({ ...section })),
  tasks: [...document.tasks],
  position,
  content,
  favorite,
});

export const scribbleKey = (storage: ExtensionStorageApi, id: string) => labKey(storage, `scribble.page:${id}`);
export async function saveScribbleFields(storage: ExtensionStorageApi, changes: { id: string; fields: JsonObject }[]) {
  if (!changes.length) return;
  const items = await Promise.all(
    changes.map(async ({ id: key, fields }) => {
      const id = scribbleKey(storage, key);
      const current = await storage.records.get(id);
      const kind = "scribble.page";
      return { id, kind, at: current?.at ?? null, replace: { ...current?.value, ...fields, kind, id: key } };
    }),
  );
  assertSaved(
    await storage.records.commit({
      operationId: crypto.randomUUID(),
      localGuards: items.map(({ id, at }) => ({ id, at })),
      edits: items.map(({ id, kind, replace }) => ({ id, kind, replace })),
    }),
  );
}
