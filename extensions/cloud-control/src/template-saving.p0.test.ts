import { expect, test } from "bun:test";
import { createMemoryRepoFiles, makeCommandContext } from "@pstdio/sdk/testing";
import { catalogPathFor, listCatalog, templateDirectory } from "./template-catalog";
import { saveTemplate } from "./template-commands";
import { createRunStorage } from "./testing/run-storage-fixture";

const manifest = (name = "worker", version = "1.0.0") => ({
  apiVersion: "pocketcoder.dev/v1",
  kind: "Template",
  metadata: { name },
  spec: { version },
});

function fixture() {
  const files = createMemoryRepoFiles();
  const ctx = makeCommandContext({
    storage: createRunStorage(),
    params: {},
    overrides: { projectFiles: files },
  });
  return { files, ctx };
}

test.each([
  JSON.stringify(manifest()),
  "apiVersion: pocketcoder.dev/v1\nkind: Template\nmetadata:\n  name: worker\nspec:\n  version: 1.0.0\n",
  "{apiVersion: pocketcoder.dev/v1, kind: Template, metadata: {name: worker}, spec: {version: 1.0.0}}",
])("save accepts JSON, block YAML and flow YAML (%s)", async (source) => {
  const { ctx, files } = fixture();
  const result = await saveTemplate.run(ctx, { source });
  expect(JSON.parse(await files.readText(result.path))).toEqual(manifest());
});

test("different template identities remain independently selectable", async () => {
  const { ctx, files } = fixture();
  const identities = [manifest("worker-1.0.0", "2.0.0"), manifest("worker", "1.0.0-2.0.0")];
  const saved = [];
  for (const template of identities) saved.push(await saveTemplate.run(ctx, { source: JSON.stringify(template) }));
  expect(saved[0]?.path).not.toBe(saved[1]?.path);
  expect(await listCatalog(files)).toHaveLength(2);
  for (const [index, template] of identities.entries()) {
    expect(await catalogPathFor(files, template.metadata.name, template.spec.version)).toBe(saved[index]?.path);
  }
});

test("saving an existing catalog identity updates its original path", async () => {
  const { ctx, files } = fixture();
  const path = `${templateDirectory}/worker-1.0.0.json`;
  await files.writeText(path, JSON.stringify(manifest()));
  const updated = { ...manifest(), metadata: { name: "worker", description: "Updated" } };
  expect((await saveTemplate.run(ctx, { source: JSON.stringify(updated) })).path).toBe(path);
  expect(await listCatalog(files)).toHaveLength(1);
  expect(JSON.parse(await files.readText(path))).toEqual(updated);
});

test("a new identity cannot overwrite a tuple-like legacy filename", async () => {
  const { ctx, files } = fixture();
  const legacy = manifest('["a', 'b","v"]');
  const path = `${templateDirectory}/${encodeURIComponent(legacy.metadata.name)}-${encodeURIComponent(legacy.spec.version)}.json`;
  await files.writeText(path, JSON.stringify(legacy));
  const result = await saveTemplate.run(ctx, { source: JSON.stringify(manifest("a-b", "v")) });
  expect(result.path).not.toBe(path);
  expect(JSON.parse(await files.readText(path))).toEqual(legacy);
  expect(await listCatalog(files)).toHaveLength(2);
  expect(await catalogPathFor(files, legacy.metadata.name, legacy.spec.version)).toBe(path);
  expect(await catalogPathFor(files, "a-b", "v")).toBe(result.path);
});

test("saving refuses to replace a catalog file edited to another identity", async () => {
  const { ctx, files } = fixture();
  const { path } = await saveTemplate.run(ctx, { source: JSON.stringify(manifest()) });
  const other = manifest("other", "2.0.0");
  await files.writeText(path, JSON.stringify(other));
  await expect(saveTemplate.run(ctx, { source: JSON.stringify(manifest()) })).rejects.toThrow("already");
  expect(JSON.parse(await files.readText(path))).toEqual(other);
});
