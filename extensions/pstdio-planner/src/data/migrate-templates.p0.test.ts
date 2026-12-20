import { expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "../commands/command-context.fixture";
import { migratePlannerStorage } from "./migrate-storage";
import { plannerStorage } from "./planner-storage.fixture";
import { listOwnedTemplates, readOwnedTemplate, saveOwnedTemplate } from "./template-store";

// Supported homes already use project collections. Import preserves the collection
// address and the file ID, including any preference applied by the old extension.
const imported = async (storage: ExtensionStorageApi, key: string, name = key) => {
  const { records, files } = storage;
  const file = await files.put({ name: `${key}.md`, data: new TextEncoder().encode(key) });
  const id = projectCollectionItemId(records.projectId, "templates", key);
  await records.commit({
    operationId: records.ids.create(),
    edits: [{ kind: "templates", id, replace: { value: { name, title: key, type: "prompt", blobId: file.id } } }],
  });
  return { id, file };
};
test("an upgrade preserves a custom file, preference and default without copying the Markdown", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const name = "custom-template";
  const { id, file } = await imported(storage, name);
  await records.commit({
    operationId: "preferences",
    edits: [
      {
        kind: "template-preferences",
        id: projectCollectionItemId(records.projectId, "template-preferences", name),
        replace: { value: { enabled: true, displayName: "Preferred", metadata: { pinned: true } } },
      },
      { kind: "setting", id: projectRecordId(records.projectId, "template-defaults"), replace: { prompt: name } },
    ],
  });
  const ctx = makeCommandContext({ storage, params: {} });
  const original = await records.get(id);
  await migratePlannerStorage(ctx);
  expect(await readOwnedTemplate(ctx, name)).toMatchObject({
    title: "Preferred",
    content: name,
    type: "prompt",
    source: "project",
  });
  expect((await listOwnedTemplates(ctx, "prompt"))[0]?.name).toBe(name);
  expect((await records.get(id))?.rev).toBe(original?.rev);
  expect((await storage.files.list()).map((row) => row.id)).toEqual([file.id]);
});

test("an unavailable file can be retried without reverting an edit to another imported template", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await imported(storage, "first");
  const { file } = await imported(storage, "second");
  const get = storage.files.getBytes;
  storage.files.getBytes = async (id) => {
    if (id === file.id) throw new Error("Source unavailable");
    return get(id);
  };
  await expect(readOwnedTemplate(ctx, "second")).rejects.toThrow("Source unavailable");
  await saveOwnedTemplate(ctx, { name: "first", title: "New title", content: "Newer", type: "prompt" });
  storage.files.getBytes = get;
  await migratePlannerStorage(ctx);
  expect(await readOwnedTemplate(ctx, "second")).toMatchObject({ content: "second" });
  expect(await readOwnedTemplate(ctx, "first")).toMatchObject({ content: "Newer", title: "New title" });
});

test("distinct imported names keep their original collection addresses", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  for (const name of ["same_name", "same-name"]) await imported(storage, name);
  await migratePlannerStorage(ctx);
  for (const name of ["same_name", "same-name"]) expect((await readOwnedTemplate(ctx, name))?.content).toBe(name);
});

test("a conflicting stored name cannot shadow or replace another template", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await imported(storage, "first");
  const { file } = await imported(storage, "second", "first");
  await expect(listOwnedTemplates(ctx)).rejects.toThrow("address");
  await expect(readOwnedTemplate(ctx, "second")).rejects.toThrow("address");
  await expect(saveOwnedTemplate(ctx, { name: "second", type: "prompt", content: "New" })).rejects.toThrow("address");
  expect((await readOwnedTemplate(ctx, "first"))?.content).toBe("first");
  expect(new TextDecoder().decode(await storage.files.getBytes(file.id))).toBe("second");
});
