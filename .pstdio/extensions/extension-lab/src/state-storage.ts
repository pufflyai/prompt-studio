import type { ExtensionStorageApi, JsonObject, WebviewEditingChange } from "@pstdio/sdk/extensions";
import { labKey, legacyChanges, readSnapshot, seedRecords, snapshot } from "./lab-records";
import { migrateScribblePageRecords } from "./scribble-pages-migration";
import { exampleNames } from "./state-defaults";

export const exampleRecordId = (storage: ExtensionStorageApi, name: string) => labKey(storage, `example:${name}`);
export const storedChangeField = (key: string) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;

// A draft, outgoing message or issue can contain arbitrarily long text. Keep each edited path independent.
export const storedChange = async (storage: ExtensionStorageApi, { path, value }: WebviewEditingChange) => {
  if (["draft", "sent", "issues", "comments"].includes(path[0])) return snapshot(storage, { path, value });
  return { path, value };
};

export const migrateExampleStorage = (storage: ExtensionStorageApi) =>
  storage.records.migrate(4, async (previous) => {
    if (previous < 1) await migrateScribblePageRecords(storage);
    if (previous >= 3) return;
    for (const name of exampleNames) {
      if (name === "scribble") continue;
      const id = exampleRecordId(storage, name);
      if (await storage.records.get(id)) continue;
      const changes = await legacyChanges(storage, name);
      if (!changes.length) continue;
      const replace: JsonObject = {};
      for (const change of changes) replace[JSON.stringify(change.path)] = await storedChange(storage, change);
      await seedRecords(storage, [{ id, kind: "example", replace }]);
    }
  });

export const readExampleChanges = async (storage: ExtensionStorageApi, name: string) => {
  const record = await storage.records.get(exampleRecordId(storage, name));
  const changes: WebviewEditingChange[] = [];
  for (const entry of Object.values(record?.value ?? {}))
    changes.push(await readSnapshot<WebviewEditingChange>(storage, entry as JsonObject));
  return changes;
};
