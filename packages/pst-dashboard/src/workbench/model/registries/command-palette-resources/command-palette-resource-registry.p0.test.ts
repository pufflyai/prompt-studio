import { describe, expect, test } from "bun:test";
import {
  type CommandPaletteResourceResult,
  createCommandPaletteResourceRegistry,
} from "./command-palette-resource-registry";

const result = (id: string): CommandPaletteResourceResult => ({ id, label: id, activate: () => {} });

describe("createCommandPaletteResourceRegistry", () => {
  test("throws on duplicate provider id", () => {
    const registry = createCommandPaletteResourceRegistry();
    registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    expect(() => registry.registerProvider({ id: "a", title: "A2", query: async () => [] })).toThrow();
  });

  test("an open palette sees providers appear, refresh and disappear", () => {
    const registry = createCommandPaletteResourceRegistry();
    const listings: string[][] = [];
    const unsubscribe = registry.store.subscribeSelector(
      (state) => state.refreshToken,
      () => listings.push(registry.listProviders().map((provider) => provider.id)),
    );
    const provider = registry.registerProvider({ id: "a", title: "A", query: async () => [] });
    registry.refresh();
    provider.dispose();
    unsubscribe();
    expect(listings).toEqual([["a"], ["a"], []]);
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

test("a slow provider never hides answered results, and a repeated query starts from them", async () => {
  const registry = createCommandPaletteResourceRegistry();
  const fast = result("fast");
  let slow = result("slow-old");
  let release = () => {};
  registry.registerProvider({ id: "fast", title: "Fast", query: async () => [fast] });
  registry.registerProvider({
    id: "slow",
    title: "Slow",
    query: () => new Promise((resolve) => (release = () => resolve([slow]))),
  });
  const shown: string[][] = [];
  const search = () => {
    const done = registry.queryProviders({
      query: "",
      limit: 10,
      onProgress: (groups) => shown.push(groups.flatMap((group) => group.results.map((item) => item.id))),
    });
    return { done };
  };

  const first = search();
  await Promise.resolve();
  await Promise.resolve();
  expect(shown).toEqual([["fast"]]);
  release();
  await first.done;
  expect(shown.at(-1)).toEqual(["fast", "slow-old"]);

  shown.length = 0;
  slow = result("slow-new");
  const second = search();
  expect(shown).toEqual([["fast", "slow-old"]]);
  release();
  expect((await second.done).flatMap((group) => group.results.map((item) => item.id))).toEqual(["fast", "slow-new"]);
  expect(shown.at(-1)).toEqual(["fast", "slow-new"]);
});
