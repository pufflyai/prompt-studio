import { expect, test } from "bun:test";
import { extensionContextApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { RecordsResourcesApi } from "pst-api-contracts/extension-kernel";
import { createMemoryRecords } from "./bun";
import { commandParamsFor, makeCommandContext } from "./command-context";

test("the public command fixture uses supplied Records and resources without a legacy context", async () => {
  const fixture = createMemoryRecords({ kinds: { task: {} }, runId: "run" });
  const resources: RecordsResourcesApi = {
    async allocate(input) {
      const id = input.id ?? fixture.records.ids.derive("task");
      await fixture.records.commit({
        operationId: input.operationId,
        edits: [{ id, kind: input.record.kind, replace: input.record.value }],
      });
      return { id, kind: input.kind, shorthand: "T-1", aliases: [] };
    },
    async allocateMany() {
      throw new Error("Supply the tested resource service");
    },
    async identity() {
      return null;
    },
    async identityMany() {
      return [];
    },
    async findByShorthand() {
      return [];
    },
    async queryRelated() {
      return { items: [], nextCursor: null };
    },
    async resolveMany() {
      return [];
    },
    async resolveOpenings() {
      return [];
    },
    async addAnchors() {},
    async removeAnchors() {},
    async queryAnchors() {
      return { items: [], nextCursor: null };
    },
    async queryAnchorsMany() {
      return { items: [], nextCursor: null };
    },
    async listAnchors() {
      return { items: [] };
    },
    async removed() {},
  };
  try {
    const params = { title: "Create task" };
    const context = makeCommandContext({ storage: fixture.storage, resources, params });
    const identity = await context.resources.allocate({
      kind: "ticket",
      operationId: "create",
      record: { kind: "task", value: { title: params.title } },
    });
    expect(context.storage).toBe(fixture.storage);
    expect((await context.storage.records.get(identity.id))?.value.title).toBe(params.title);
    expect(commandParamsFor(context)).toBe(params);
    expect(Reflect.get(context, extensionContextApi)).toBe(recordsExtensionApi);
    expect(Object.keys(context.storage).sort()).toEqual(["assets", "files", "records"]);
    expect("record" in context.activity).toBeFalse();
  } finally {
    await fixture.close();
  }
});

test("the default testing entry bundles for browsers without the Bun SQLite fixture", async () => {
  const result = await Bun.build({
    entrypoints: [new URL("./index.ts", import.meta.url).pathname],
    target: "browser",
    format: "esm",
    external: ["yjs"],
  });
  expect(result.success, result.logs.map(String).join("\n")).toBeTrue();
  expect(result.outputs.length).toBeGreaterThan(0);
});

test("a command without a resource service can read an empty project but cannot invent an allocation", async () => {
  const fixture = createMemoryRecords({ kinds: {} });
  try {
    const ctx = makeCommandContext({ storage: fixture.storage, params: {} });
    expect(await ctx.resources.identityMany({ kind: "issue", ids: ["a", "b"] })).toEqual([null, null]);
    expect(
      await ctx.resources.queryAnchors({ resource: { type: "session", id: "s" }, direction: "both", limit: 1 }),
    ).toEqual({ items: [], nextCursor: null });
    await expect(
      ctx.resources.allocate({ kind: "issue", operationId: "one", record: { kind: "issue", value: {} } }),
    ).rejects.toThrow("resource service");
    await expect(ctx.sessions.addAnchors("s", [])).rejects.toThrow("resource service");
  } finally {
    await fixture.close();
  }
});
