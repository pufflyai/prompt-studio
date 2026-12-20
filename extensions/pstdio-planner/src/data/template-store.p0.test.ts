import { afterEach, describe, expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { type CommandContextInput, makeCommandContext as createContext } from "@pstdio/sdk/testing";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import {
  deleteOwnedTemplate,
  listOwnedTemplates,
  readOwnedTemplate,
  resetOwnedTemplate,
  saveOwnedTemplate,
} from "./template-store";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
const templateStorage = () => {
  const fixture = createMemoryRecords({ kinds: { templates: {}, "template-preferences": {}, setting: {} } });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
const makeCommandContext = (input: CommandContextInput<Record<string, never>>) =>
  createContext({
    ...input,
    overrides: { packageFiles: { readText: async () => "Shipped content" }, ...input.overrides },
  });
const preference = async (
  storage: ReturnType<typeof templateStorage>,
  name: string,
  value: { enabled: boolean; displayName: string | null; metadata?: Record<string, never> },
) => {
  const { records } = storage;
  await records.commit({
    operationId: records.ids.create(),
    edits: [
      {
        id: projectCollectionItemId(records.projectId, "template-preferences", name),
        kind: "template-preferences",
        replace: { value },
      },
    ],
  });
};
const rejectWrite = (storage: ReturnType<typeof templateStorage>, message: string) => ({
  ...storage,
  records: {
    ...storage.records,
    commit: async () => {
      throw new Error(message);
    },
  },
});

describe("planner template storage", () => {
  test("prefers a project override to the shipped package asset", async () => {
    const storage = templateStorage();
    const ctx = makeCommandContext({
      storage,
      params: {},
      overrides: { packageFiles: { readText: async () => "Shipped content" } },
    });

    expect((await readOwnedTemplate(ctx, "implement-ticket"))?.content).toBe("Shipped content");
    await saveOwnedTemplate(ctx, {
      name: "implement-ticket",
      title: "Implement ticket",
      type: "prompt",
      content: "Project override",
    });

    expect((await readOwnedTemplate(ctx, "implement-ticket"))?.content).toBe("Project override");
    expect(await listOwnedTemplates(ctx, "prompt")).toContainEqual({
      name: "implement-ticket",
      title: "Implement ticket",
      type: "prompt",
      source: "project",
      packageVersion: expect.any(String),
    });
  });

  test("keeps the previous override when its replacement record cannot be saved", async () => {
    const storage = templateStorage();
    const base = makeCommandContext({ storage, params: {} });
    await saveOwnedTemplate(base, {
      name: "implement-ticket",
      type: "prompt",
      content: "Previous override",
    });
    const failingStorage = rejectWrite(storage, "write failed");
    const failing = makeCommandContext({ storage: failingStorage, params: {} });

    await expect(
      saveOwnedTemplate(failing, {
        name: "implement-ticket",
        type: "prompt",
        content: "Replacement",
      }),
    ).rejects.toThrow("write failed");
    expect((await readOwnedTemplate(base, "implement-ticket"))?.content).toBe("Previous override");
  });

  test("keeps a template readable when its logical deletion fails", async () => {
    const storage = templateStorage();
    const base = makeCommandContext({ storage, params: {} });
    await saveOwnedTemplate(base, { name: "custom", type: "prompt", content: "Keep me" });
    const failing = makeCommandContext({ storage: rejectWrite(storage, "delete failed"), params: {} });
    await expect(deleteOwnedTemplate(failing, "custom")).rejects.toThrow("delete failed");
    expect((await readOwnedTemplate(base, "custom"))?.content).toBe("Keep me");
  });

  test("applies migrated preferences and orders the configured default first", async () => {
    const storage = templateStorage();
    const ctx = makeCommandContext({ storage, params: {} });
    await preference(storage, "implement-ticket", {
      enabled: true,
      displayName: "My implementation prompt",
      metadata: {},
    });
    await preference(storage, "refine-ticket", {
      enabled: false,
      displayName: null,
      metadata: {},
    });
    await storage.records.commit({
      operationId: "default",
      edits: [
        {
          id: projectRecordId(storage.records.projectId, "template-defaults"),
          kind: "setting",
          replace: { prompt: "implement-ticket" },
        },
      ],
    });

    const prompts = await listOwnedTemplates(ctx, "prompt");

    expect(prompts[0]).toMatchObject({ name: "implement-ticket", title: "My implementation prompt" });
    expect(prompts.some((template) => template.name === "refine-ticket")).toBe(false);
    expect((await readOwnedTemplate(ctx, "implement-ticket"))?.title).toBe("My implementation prompt");
    expect(await readOwnedTemplate(ctx, "refine-ticket")).toBeNull();
  });
});

test("template reads identify package defaults and project overrides", async () => {
  const ctx = makeCommandContext({ storage: templateStorage(), params: {} });
  expect(await readOwnedTemplate(ctx, "cleanup-board")).toMatchObject({
    source: "package",
    packageVersion: expect.any(String),
  });
  await saveOwnedTemplate(ctx, { name: "cleanup-board", type: "prompt", content: "My cleanup" });
  expect(await readOwnedTemplate(ctx, "cleanup-board")).toMatchObject({
    source: "project",
    content: "My cleanup",
    packageVersion: expect.any(String),
  });
  expect(await listOwnedTemplates(ctx, "prompt")).toContainEqual(
    expect.objectContaining({ name: "cleanup-board", source: "project" }),
  );
});

test("reset restores the current package template without changing other overrides", async () => {
  const storage = templateStorage();
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: { packageFiles: { readText: async () => "Current shipped cleanup" } },
  });
  await saveOwnedTemplate(ctx, { name: "cleanup-board", type: "prompt", content: "Old cleanup" });
  await saveOwnedTemplate(ctx, { name: "implement-ticket", type: "prompt", content: "Keep my implementation" });
  const record = (await storage.records.get(projectCollectionItemId(ctx.projectId, "templates", "cleanup-board")))
    ?.value;
  expect(await resetOwnedTemplate(ctx, "cleanup-board")).toMatchObject({
    source: "package",
    content: "Current shipped cleanup",
  });
  expect(
    (await storage.records.get(projectCollectionItemId(ctx.projectId, "templates", "cleanup-board")))?.value.value,
  ).toBeUndefined();
  await expect(storage.files.getBytes(String((record!.value as { blobId: string }).blobId))).rejects.toThrow();
  expect(await readOwnedTemplate(ctx, "implement-ticket")).toMatchObject({
    source: "project",
    content: "Keep my implementation",
  });
  await deleteOwnedTemplate(ctx, "cleanup-board");
  expect(await readOwnedTemplate(ctx, "cleanup-board")).toBeNull();
  expect(await resetOwnedTemplate(ctx, "cleanup-board")).toMatchObject({ source: "package" });
});

test("reset rejects custom templates and preserves their contents", async () => {
  const ctx = makeCommandContext({ storage: templateStorage(), params: {} });
  await saveOwnedTemplate(ctx, { name: "custom", type: "prompt", content: "My custom template" });
  await expect(resetOwnedTemplate(ctx, "custom")).rejects.toThrow("No package template to restore");
  expect(await readOwnedTemplate(ctx, "custom")).toMatchObject({ content: "My custom template" });
});

test("failed reset preserves the override and its attachment", async () => {
  const storage = templateStorage();
  const base = makeCommandContext({ storage, params: {} });
  await saveOwnedTemplate(base, { name: "cleanup-board", type: "prompt", content: "Keep this cleanup" });
  const ctx = makeCommandContext({ storage: rejectWrite(storage, "write failed"), params: {} });
  await expect(resetOwnedTemplate(ctx, "cleanup-board")).rejects.toThrow("write failed");
  expect(await readOwnedTemplate(base, "cleanup-board")).toMatchObject({
    source: "project",
    content: "Keep this cleanup",
  });
});

test("reset preserves display and disabled preferences", async () => {
  const storage = templateStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await saveOwnedTemplate(ctx, { name: "cleanup-board", type: "prompt", content: "Old cleanup" });
  await preference(storage, "cleanup-board", { enabled: false, displayName: "My cleanup" });
  expect(await resetOwnedTemplate(ctx, "cleanup-board")).toBeNull();
  await preference(storage, "cleanup-board", { enabled: true, displayName: "My cleanup" });
  expect(await readOwnedTemplate(ctx, "cleanup-board")).toMatchObject({ source: "package", title: "My cleanup" });
});

test("failed package read preserves the saved override during reset", async () => {
  const storage = templateStorage();
  const base = makeCommandContext({ storage, params: {} });
  await saveOwnedTemplate(base, { name: "cleanup-board", type: "prompt", content: "Keep this cleanup" });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      packageFiles: {
        readText: async () => {
          throw new Error("Package file unavailable");
        },
      },
    },
  });
  await expect(resetOwnedTemplate(ctx, "cleanup-board")).rejects.toThrow("Package file unavailable");
  expect(await readOwnedTemplate(base, "cleanup-board")).toMatchObject({
    source: "project",
    content: "Keep this cleanup",
  });
});

test("an imported override can be replaced, reset and saved again without embedding its body", async () => {
  const storage = templateStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const name = "cleanup-board";
  const old = await storage.files.put({ name: "old.md", data: new TextEncoder().encode("From the old project") });
  const id = projectCollectionItemId(ctx.projectId, "templates", name);
  await storage.records.commit({
    operationId: "import",
    edits: [
      {
        id,
        kind: "templates",
        replace: { value: { name, type: "prompt", title: "Old", blobId: old.id }, sortOrder: null },
      },
    ],
  });
  expect((await readOwnedTemplate(ctx, name))?.content).toBe("From the old project");
  const content = "存".repeat(450000);
  await saveOwnedTemplate(ctx, { name, type: "prompt", content });
  expect((await readOwnedTemplate(ctx, name))?.content).toBe(content);
  expect(JSON.stringify(await storage.records.get(id))).not.toContain("存");
  await expect(storage.files.getBytes(old.id)).rejects.toThrow();
  expect((await resetOwnedTemplate(ctx, name))?.source).toBe("package");
  expect((await saveOwnedTemplate(ctx, { name, type: "prompt", content: "Next" }))?.content).toBe("Next");
});

test("a stale save keeps the concurrent replacement and releases the refused attachment", async () => {
  const storage = templateStorage();
  const base = makeCommandContext({ storage, params: {} });
  const template = { name: "custom", type: "prompt" };
  await saveOwnedTemplate(base, { ...template, content: "Before" });
  const stale = makeCommandContext({
    storage: {
      ...storage,
      records: {
        ...storage.records,
        commit: async (input) => {
          await saveOwnedTemplate(base, { ...template, content: "Concurrent" });
          return storage.records.commit(input);
        },
      },
    },
    params: {},
  });
  await expect(saveOwnedTemplate(stale, { ...template, content: "Stale" })).rejects.toThrow("changed");
  expect((await readOwnedTemplate(base, template.name))?.content).toBe("Concurrent");
  expect(await storage.files.list()).toHaveLength(1);
});

test("a lost response after saving does not remove the durable template's file", async () => {
  const storage = templateStorage();
  const ctx = makeCommandContext({
    storage: {
      ...storage,
      records: {
        ...storage.records,
        commit: async (input) => {
          await storage.records.commit(input);
          throw new Error("response lost");
        },
      },
    },
    params: {},
  });
  await expect(saveOwnedTemplate(ctx, { name: "custom", type: "prompt", content: "Durable" })).rejects.toThrow(
    "response lost",
  );
  expect((await readOwnedTemplate(ctx, "custom"))?.content).toBe("Durable");
});
