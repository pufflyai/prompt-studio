import { expect, test } from "bun:test";
import type { ControlParam, ControlValueMap } from "@pstdio/sdk/extensions";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { automationPolicyCommand } from "../commands/automation-policy";
import { makeCommandContext } from "../commands/command-context.fixture";
import { statusesCollection } from "../data/collections";
import { selectedReviewHarness } from "../data/review-harness";
import { emptyWorkflowStatuses, readCompletedStatusIds } from "../data/workflow-statuses";
import { queryWorkflowSettings, saveWorkflowSettings } from "./workflow-settings";

test("an unconfigured project uses the built-in workflow statuses and an automation limit of eight", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: { settings: { all: async () => ({}), get: async () => undefined } },
  });
  const result = await queryWorkflowSettings(ctx);
  expect(result.groups.map(({ id }) => id)).toEqual(["automation", "implementation", "workflow"]);
  expect(result.values).toMatchObject({
    "automation.maxInProgress": 8,
    completedStatusIds: ["done"],
    blockedStatusIds: ["blocked"],
    activeStatusIds: ["in-progress", "in-review"],
  });
  expect(await readCompletedStatusIds(ctx)).toEqual(["done"]);
  expect(await automationPolicyCommand.run(ctx, {})).toEqual({ maxInProgress: 8 });
});

test("native workflow controls expose current status IDs, icons, colors, and saved selections", async () => {
  const storage = createMemoryStorage();
  const selections = { ...emptyWorkflowStatuses(), completedStatusIds: ["custom"] };
  const settings: Record<string, unknown> = { "workflow.statuses": selections };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      settings: {
        all: async () => settings,
        set: async (key, value) => {
          settings[key] = value;
        },
      },
    },
  });
  await statusesCollection(storage).put("custom", {
    id: "custom",
    name: "Delivered",
    sortOrder: 0,
    icon: "status-done",
    color: "green",
  } as never);
  const result = await queryWorkflowSettings(ctx);
  expect(result.values).toMatchObject(selections);
  expect(result.groups?.find((group) => group.id === "workflow")?.params[0]).toMatchObject({
    type: "selection",
    multiSelect: true,
    options: [{ id: "custom", icon: "status-done", color: "green" }],
  });
  await saveWorkflowSettings(ctx, result.values);
  expect(settings["implementation.adversarialReview"]).toBe(true);
  expect(settings["workflow.statuses"]).toEqual({ ...selections, mergeTargetStatusId: null });
});

test("workflow settings save a paused automation limit and preserve deliberately cleared statuses", async () => {
  const settings: Record<string, unknown> = {};
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      settings: {
        all: async () => settings,
        get: async (key) => settings[key] as never,
        set: async (key, value) => {
          settings[key] = value;
        },
      },
    },
  });
  const initial = await queryWorkflowSettings(ctx);
  const cleared = { ...initial.values, ...emptyWorkflowStatuses(), "automation.maxInProgress": 0 };
  await saveWorkflowSettings(ctx, cleared);
  expect((await queryWorkflowSettings(ctx)).values).toMatchObject(cleared);
  expect(await readCompletedStatusIds(ctx)).toEqual([]);
  expect(await automationPolicyCommand.run(ctx, {})).toEqual({ maxInProgress: 0 });
  await expect(saveWorkflowSettings(ctx, { ...cleared, "automation.maxInProgress": -1 })).rejects.toThrow(
    "Enter a whole number",
  );
  expect(await automationPolicyCommand.run(ctx, {})).toEqual({ maxInProgress: 0 });
});

test("the reviewer model stays unselected until chosen, and turning the review off returns to the default", async () => {
  const settings: Record<string, unknown> = { "workflow.statuses": emptyWorkflowStatuses() };
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      settings: {
        all: async () => settings,
        set: async (key, value) => {
          settings[key] = value;
        },
      },
    },
  });
  const picker = async () =>
    (await queryWorkflowSettings(ctx)).groups
      .flatMap(({ params }): ControlParam[] => params)
      .find(({ id }) => id === "implementation.reviewHarness");
  const initial = await queryWorkflowSettings(ctx);
  expect(initial.values).toMatchObject({ "implementation.reviewHarness": { harnessId: "" } });
  const values = { ...initial.values, "implementation.adversarialReview": true };
  await saveWorkflowSettings(ctx, values);
  expect(await picker()).toMatchObject({ readOnly: false });
  expect(selectedReviewHarness(settings)).toBeUndefined();

  const harness = { harnessId: "codex", model: "example-model", params: { effort: "high" } };
  const chosen = { ...values, "implementation.reviewHarness": harness };
  await saveWorkflowSettings(ctx, chosen);
  expect(selectedReviewHarness(settings)).toEqual(harness);
  expect((await queryWorkflowSettings(ctx)).values).toMatchObject({ "implementation.reviewHarness": harness });

  await saveWorkflowSettings(ctx, { ...chosen, "implementation.adversarialReview": false });
  expect(selectedReviewHarness(settings)).toBeUndefined();
  expect((await queryWorkflowSettings(ctx)).values).toMatchObject({
    "implementation.reviewHarness": { harnessId: "" },
  });
  expect(await picker()).toMatchObject({ readOnly: true });
});

test("workflow settings keep the target branch as free text", async () => {
  const settings: Record<string, unknown> = { "implementation.defaultTargetBranch": "origin/old-release" };
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      settings: {
        all: async () => settings,
        set: async (key, value) => {
          settings[key] = value;
        },
      },
    },
  });
  const result = await queryWorkflowSettings(ctx);
  const branch = result.groups
    ?.flatMap((group) => group.params)
    .find((param) => param.id === "implementation.defaultTargetBranch");
  expect(branch).toMatchObject({ type: "text", singleLine: true, defaultValue: "origin/old-release" });
  await saveWorkflowSettings(ctx, { ...result.values, "implementation.defaultTargetBranch": "main" });
  expect(settings["implementation.defaultTargetBranch"]).toBe("main");
});

test("the reviewer keeps a profile reference in the shared model picker", async () => {
  const settings: Record<string, unknown> = { "workflow.statuses": emptyWorkflowStatuses() };
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      settings: {
        all: async () => settings,
        set: async (key, value) => {
          settings[key] = value;
        },
      },
    },
  });
  Object.assign(ctx.sessions, { checkHarnesses: async () => [] });
  const initial = await queryWorkflowSettings(ctx);
  const key = "implementation.reviewHarness";
  const reference = { profileId: "saved" };
  await saveWorkflowSettings(ctx, {
    ...initial.values,
    [key]: reference as unknown as ControlValueMap[string],
    "implementation.adversarialReview": true,
  });
  expect(settings[key]).toEqual(reference);
  const form = await queryWorkflowSettings(ctx);
  expect(form.values).toMatchObject({ [key]: reference });
  const controls = form.groups.flatMap((g) => g.params);
  expect(controls.find((p) => p.id === key)).toMatchObject({
    type: "harness",
    profileReferences: true,
    defaultValue: reference,
  });
  expect(controls.some((p) => p.id === "profileId")).toBe(false);
  Reflect.deleteProperty(ctx.sessions, "checkHarnesses");
  const legacy = await queryWorkflowSettings(ctx);
  expect(legacy.groups.flatMap((g) => g.params).some((p) => p.id === key)).toBe(false);
  await saveWorkflowSettings(ctx, legacy.values);
  expect(settings[key]).toEqual(reference);
});
