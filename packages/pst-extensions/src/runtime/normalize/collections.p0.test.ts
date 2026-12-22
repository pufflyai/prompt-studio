import { expect, test } from "bun:test";
import { defineCollection, defineCommand, EXTENSION_API_VERSION } from "@pstdio/sdk/extensions";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "../normalize";

const fields = defineCommand({ id: "fields", title: "Fields", readOnly: true, run: () => ({ fields: [] }) });
const query = defineCommand({ id: "page", title: "Page", readOnly: true, run: () => ({ rows: [] }) });
const write = defineCommand({ id: "write", title: "Write", mutating: true, run: () => null });
const tasks = defineCollection({
  id: "tasks",
  fields: fields.ref,
  query: query.ref,
  refreshEvents: ["test.tasks.changed"],
});
const loadRaw = (collections: unknown) => {
  const source: LoadedExtensionSource = {
    packagePath: "/example",
    sourcePath: "/example/extension.ts",
    sourceKind: "local_path",
    manifest: {
      id: "test.tasks",
      publisher: "test",
      name: "tasks",
      displayName: "Tasks",
      version: "1.0.0",
      main: "./extension.ts",
      enginesPstdio: `^${EXTENSION_API_VERSION}`,
    },
    definition: { commands: [fields, query, write], collections: collections as (typeof tasks)[] },
  };
  return normalizeExtensionSources([source]);
};
const load = (...collections: (typeof tasks)[]) => loadRaw(collections);
test("a collection exposes independently addressable reads with no UI", () => {
  const runtime = load(tasks);
  expect(runtime.diagnostics).toEqual([]);
  expect(runtime.views).toEqual([]);
  expect(runtime.collections).toMatchObject([
    {
      id: "test.tasks.collection.tasks",
      fieldsCommandId: "test.tasks.command.fields",
      queryCommandId: "test.tasks.command.page",
      refreshEventIds: ["test.tasks.changed"],
    },
  ]);
});
test("duplicate collections, spoofed ownership and unsafe reads fail closed", () => {
  for (const runtime of [
    load(tasks, tasks),
    load({ ...tasks, fields: tasks.query }),
    load({ ...tasks, id: "My/Tasks", ref: { ...tasks.ref, id: "My/Tasks" } }),
    load({ ...tasks, fields: write.ref }),
    load({ ...tasks, query: { ...tasks.query, extensionId: "other.tasks" } }),
    load({ ...tasks, fields: { ...tasks.fields, id: "missing" } }),
  ]) {
    expect(runtime.collections ?? []).toEqual([]);
    expect(runtime.diagnostics.some((item) => item.severity === "error")).toBe(true);
  }
});

test("malformed declarations produce diagnostics without crashing the catalog", () => {
  for (const value of [{}, [null, tasks]])
    expect(loadRaw(value).diagnostics.some((d) => d.severity === "error")).toBe(true);
});
