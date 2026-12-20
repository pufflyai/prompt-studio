import { afterEach, expect, test } from "bun:test";
import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import extension from "../extension";
import { createSetupState } from "./state";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
const setupStorage = () => {
  const fixture = createMemoryRecords({ kinds: extension.storage!.kinds });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});

const fixture = () => {
  const values = new Map<string, unknown>([["hidden", false]]);
  const selected: string[][] = [];
  const context = {
    projectId: "example",
    storage: setupStorage(),
    settings: {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: unknown) => {
        values.set(key, value);
      },
    },
    extensions: {
      list: async () => ({
        extensions: [],
        marketplace: [{ extensionId: "pstdio.pstdio-skill-browser", installName: "pstdio-skill-browser" }],
      }),
      install: async (names: string[]) => {
        selected.push(names);
      },
    },
  } as unknown as ExtensionContextBase;
  return { selected, context, state: createSetupState() };
};
test("remembered choices use project storage while explicit selection queues the current project", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "harnesses", harnesses: ["codex", "codex"] });
  expect(selected).toEqual([["harness-codex"]]);
  expect((await state.read(context)).harnesses).toEqual(["codex"]);
  expect((await createSetupState().read(context)).harnesses).toEqual(["codex"]);
});
test("Skip and visibility save without installing unsubmitted choices", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "visibility", hidden: true });
  expect(await state.read(context)).toMatchObject({ hidden: true, completed: false });
  await state.update(context, { step: "skip" });
  expect(await state.read(context)).toMatchObject({ hidden: true, completed: true });
  expect(selected).toEqual([]);
});
test("no harness and no work keep foundation defaults without optional tools", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "harnesses", harnesses: [] });
  await state.update(context, { step: "complete", workAreas: [] });
  expect(selected).toEqual([[], ["pstdio.base-themes"]]);
  expect(await state.read(context)).toMatchObject({ completed: true, harnesses: [], workAreas: [] });
});
test("Coding installs Workspaces with its selected tools", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "complete", workAreas: ["coding"] });
  expect(selected).toEqual([["pstdio.code"]]);
});
test("Project planning installs its selected tools", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "complete", workAreas: ["planning"] });
  expect(selected).toEqual([["pstdio.planning"]]);
});
test("a failed durable selection leaves remembered choices editable for recovery", async () => {
  const { context, state } = fixture();
  context.extensions!.install = async () => {
    throw new Error("catalog unavailable");
  };
  await expect(state.update(context, { step: "harnesses", harnesses: ["pi"] })).rejects.toThrow("catalog unavailable");
  expect((await state.read(context)).harnesses).toBeNull();
  context.extensions!.install = async () => {};
  expect(await state.update(context, { step: "harnesses", harnesses: ["pi"] })).toMatchObject({ harnesses: ["pi"] });
});

test("device preferences remain readable when catalog and harness detection are unavailable", async () => {
  const { context, state } = fixture();
  await state.update(context, { step: "visibility", hidden: true });
  context.extensions!.list = async () => {
    throw new Error("catalog unavailable");
  };
  const { commands } = await import("./commands");
  expect(await commands.preferences.run(context as never, {})).toMatchObject({ hidden: true });
});

test("work areas queue their published packs once, independent of embedded tool lists", async () => {
  const { context, state, selected } = fixture();
  await state.update(context, { step: "complete", workAreas: ["coding", "planning", "coding"] });
  expect(selected).toEqual([["pstdio.code", "pstdio.planning"]]);
});

test("Coding install failures still leave completion editable", async () => {
  const { context, state } = fixture();
  context.extensions!.install = async () => {
    throw Error("installation failed");
  };
  await expect(state.update(context, { step: "complete", workAreas: ["coding"] })).rejects.toThrow(
    "installation failed",
  );
  expect((await state.read(context)).completed).toBe(false);
});

test("an unfinished project keeps its submitted step across another project's skip", async () => {
  const { context, state } = fixture();
  const first = { ...context, projectId: "first" };
  const second = { ...context, projectId: "second", storage: setupStorage() };
  await state.update(first, { step: "harnesses", harnesses: [] });
  expect((await state.load(second)).resumeWork).toBe(false);
  await state.update(second, { step: "skip" });
  expect(await createSetupState().read(first)).toMatchObject({ completed: false, harnesses: [] });
  expect((await createSetupState().load(first)).resumeWork).toBe(true);
  expect(await createSetupState().read(second)).toMatchObject({ completed: true });
});

test("opening records started, loading Skip survives reload, and a late start cannot undo it", async () => {
  const { context, state } = fixture();
  expect(await state.status(context)).toBe("new");
  await state.update(context, { step: "start" });
  expect(await state.status(context)).toBe("started");
  await state.update(context, { step: "skip" });
  await state.update(context, { step: "start" });
  expect(await createSetupState().status(context)).toBe("skipped");
  await state.update(context, { step: "complete", workAreas: [] });
  expect(await createSetupState().status(context)).toBe("completed");
});

test("a delayed start cannot overwrite a skip from another setup view", async () => {
  const { context, state } = fixture();
  const records = context.storage.records;
  const commit = records.commit;
  records.commit = async (input) => {
    records.commit = commit;
    await createSetupState().update(context, { step: "skip" });
    return commit(input);
  };
  expect((await state.update(context, { step: "start" })).completed).toBe(true);
  expect(await state.status(context)).toBe("skipped");
});
