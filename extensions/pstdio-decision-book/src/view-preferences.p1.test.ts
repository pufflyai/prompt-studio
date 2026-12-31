import { expect, test } from "bun:test";
import type { BookClient } from "./client";
import { viewStorage } from "./view-preferences";

type Preferences = Pick<BookClient["preferences"], "get" | "set">;

test("saved view state survives reopening and stays separate by tab, workspace and chapter", async () => {
  const values = new Map<string, Parameters<Preferences["set"]>[1]>();
  const preferences: Preferences = {
    async get(name, scope) {
      return values.get(scope?.scopeId + name);
    },
    async set(name, value, scope) {
      values.set(scope?.scopeId + name, value);
      return { name, value };
    },
  };
  const warn = () => { throw new Error("Save failed"); };
  const open = (id = "one", chapter?: number) => viewStorage(preferences, id, "Decisions", warn, chapter);
  const decisions = await open();
  const ideas = await viewStorage(preferences, "one", "Ideas", warn);
  const snapshot = JSON.stringify({ mode: "Domain", showDomain: true, collapsed: ["Navigation"] });
  decisions.setItem("list", snapshot);
  ideas.setItem("list", "sort by creation date");
  await Promise.resolve();
  expect((await open()).getItem("list")).toBe(snapshot);
  expect((await viewStorage(preferences, "one", "Ideas", warn)).getItem("list")).toBe("sort by creation date");
  expect((await open("two")).getItem("list")).toBeNull();
  expect((await open("one", 3)).getItem("list")).toBeNull();
});

test("a slow save cannot overwrite a later choice and failures reach the view", async () => {
  const slow = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const saved: unknown[] = [];
  let failed = false;
  const preferences: Preferences = {
    async get() { return undefined; },
    async set(name, value) {
      if (!failed) {
        await slow.promise;
        throw new Error("Offline");
      }

      saved.push(value);
      finished.resolve();
      return { name, value };
    },
  };
  const view = await viewStorage(preferences, "one", "Decisions", () => { failed = true; });
  view.setItem("filter", "Core");
  view.setItem("filter", "Workbench");
  expect(view.getItem("filter")).toBe("Workbench");
  slow.resolve();
  await finished.promise;
  expect(failed).toBe(true);
  expect(saved).toEqual([{ filter: "Workbench" }]);
});
