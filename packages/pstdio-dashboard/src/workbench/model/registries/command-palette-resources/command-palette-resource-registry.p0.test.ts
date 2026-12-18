import { describe, expect, test } from "bun:test";
import {
  type CommandPaletteResourceResult,
  createCommandPaletteResourceRegistry,
} from "./command-palette-resource-registry";

const result = (id: string): CommandPaletteResourceResult => ({ id, label: id, activate: () => {} });

describe("createCommandPaletteResourceRegistry", () => {
  test("registers and lists providers", () => {
    const registry = createCommandPaletteResourceRegistry();
    registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    expect(registry.listProviders().map((provider) => provider.id)).toEqual(["a"]);
  });

  test("throws on duplicate provider id", () => {
    const registry = createCommandPaletteResourceRegistry();
    registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    expect(() => registry.registerProvider({ id: "a", title: "A2", query: async () => [] })).toThrow();
  });

  test("an open palette lists again when a provider registers or unregisters", () => {
    const registry = createCommandPaletteResourceRegistry();
    const before = registry.store.getState().refreshToken;
    const disposable = registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    expect(registry.store.getState().refreshToken).toBe(before + 1);
    disposable.dispose();
    expect(registry.store.getState().refreshToken).toBe(before + 2);
  });

  test("unregisters via disposable", () => {
    const registry = createCommandPaletteResourceRegistry();
    const disposable = registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    disposable.dispose();
    expect(registry.listProviders()).toEqual([]);
  });

  test("queries providers and aggregates results per provider", async () => {
    const registry = createCommandPaletteResourceRegistry();
    const s1 = result("s1");
    const s2 = result("s2");
    registry.registerProvider({ id: "slides", title: "Slides", query: async () => [s1, s2] });

    const results = await registry.queryProviders({ query: "intro", limit: 10 });

    expect(results).toEqual([{ providerId: "slides", title: "Slides", results: [s1, s2] }]);
  });

  test("isolates a failing provider so peers still return results", async () => {
    const registry = createCommandPaletteResourceRegistry();
    const ok = result("a");
    registry.registerProvider({ id: "ok", title: "Ok", query: async () => [ok] });
    registry.registerProvider({
      id: "boom",
      title: "Boom",
      query: async () => {
        throw new Error("provider exploded");
      },
    });

    const results = await registry.queryProviders({ query: "x", limit: 5 });
    await expect(
      registry.queryProviders({ query: "x", limit: 5, page: { next: new Map(), requireComplete: true } }),
    ).rejects.toThrow("provider exploded");

    expect(results).toEqual([
      { providerId: "ok", title: "Ok", results: [ok] },
      { providerId: "boom", title: "Boom", results: [] },
    ]);
  });

  test("refresh bumps the refresh token", () => {
    const registry = createCommandPaletteResourceRegistry();
    const before = registry.store.getState().refreshToken;
    registry.refresh();
    expect(registry.store.getState().refreshToken).toBe(before + 1);
  });
});

test("resource parameter queries only invoke providers for that declared kind", async () => {
  const registry = createCommandPaletteResourceRegistry();
  const queried: string[] = [];
  for (const [id, resourceKind] of [
    ["sessions", "session"],
    ["notes", "note"],
    ["global", undefined],
  ] as const) {
    const provider = {
      id,
      title: id,
      resourceKind,
      query: async () => {
        queried.push(id);
        return [result(id)];
      },
    };
    registry.registerProvider(provider);
  }
  const context = { query: "saved", limit: 100, resourceType: "session" };
  expect((await registry.queryProviders(context)).map((group) => group.providerId)).toEqual(["sessions"]);
  expect(queried).toEqual(["sessions"]);
});

test("failed refreshes preserve live results only within the same search", async () => {
  const registry = createCommandPaletteResourceRegistry();
  const live = {
    ...result("build"),
    target: { kind: "href" as const, href: "https://example.org/run" },
    indicator: { icon: "timer" },
  };
  let failed = false;
  let items = [live];
  registry.registerProvider({
    id: "builds",
    title: "Builds",
    query: async () => {
      if (failed) throw Error("offline");
      return items;
    },
  });
  const scope = {};
  const read = async (query = "run", liveScope = scope) =>
    (await registry.queryProviders({ query, limit: 10, liveScope }))[0]?.results;
  expect(await read()).toEqual([live]);
  failed = true;
  expect(await read()).toEqual([live]);
  expect(await read("run", {})).toEqual([]);
  expect(await read("new")).toEqual([]);
  failed = false;
  items = [];
  expect(await read()).toEqual([]);
  failed = true;
  expect(await read()).toEqual([]);
});
