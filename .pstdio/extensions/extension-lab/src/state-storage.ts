import type { ExtensionStorageApi, JsonObject, WebviewEditingChange } from "@pstdio/sdk/extensions";
import { assertSaved, labKey, legacyChanges, readSnapshot, seedRecords, snapshot } from "./lab-records";
import { migrateScribblePageRecords } from "./scribble-pages-migration";
import { exampleNames } from "./state-defaults";

export const exampleRecordId = (storage: ExtensionStorageApi, name: string) => labKey(storage, `example:${name}`);
export const storedChangeField = (key: string) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;

// Drafts, messages, issues, briefs and dashboard definitions can be large. Keep each edited path independent.
export const storedChange = async (storage: ExtensionStorageApi, { path, value }: WebviewEditingChange) => {
  if (["draft", "sent", "issues", "comments", "brief", "dashboard"].includes(path[0]))
    return snapshot(storage, { path, value });
  return { path, value };
};

async function migrateExample(storage: ExtensionStorageApi, name: string, previous: number) {
  const id = exampleRecordId(storage, name);
  const existing = await storage.records.get(id);
  if (existing) {
    const { $legacyMap, ...fields } = existing.value;
    if ($legacyMap && typeof $legacyMap === "object" && !Array.isArray($legacyMap)) {
      const replace = Object.keys(fields).length ? fields : $legacyMap;
      assertSaved(
        await storage.records.commit({
          operationId: crypto.randomUUID(),
          conditional: true,
          observed: existing.at,
          localGuards: [{ id, at: existing.at }],
          edits: [{ kind: "example", id, replace }],
        }),
      );
    }
    return;
  }
  if (previous >= 3) return;
  const changes = await legacyChanges(storage, name);
  if (!changes.length) return;
  const replace: JsonObject = {};
  for (const change of changes) replace[JSON.stringify(change.path)] = await storedChange(storage, change);
  await seedRecords(storage, [{ id, kind: "example", replace }]);
}

export const migrateExampleStorage = (storage: ExtensionStorageApi) =>
  storage.records.migrate(4, async (previous) => {
    if (previous < 1) await migrateScribblePageRecords(storage);
    for (const name of exampleNames) {
      if (name === "scribble") continue;
      await migrateExample(storage, name, previous);
    }
  });

export const readExampleChanges = async (storage: ExtensionStorageApi, name: string) => {
  const record = await storage.records.get(exampleRecordId(storage, name));
  const changes: WebviewEditingChange[] = [];
  const { $legacyMap, ...fields } = record?.value ?? {};
  for (const entry of Object.values(fields))
    changes.push(await readSnapshot<WebviewEditingChange>(storage, entry as JsonObject));
  return changes;
};
