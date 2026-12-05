import { expect, test } from "bun:test";
import type { ControlParam } from "@pstdio/sdk/extensions";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { statusesCollection } from "../data/collections";
import { selectedReviewHarness } from "../data/review-harness";
import { emptyWorkflowStatuses } from "../data/workflow-statuses";
import { queryWorkflowSettings, saveWorkflowSettings } from "./workflow-settings";

test("native workflow controls expose current status IDs, icons, colors, and saved selections", async () => {
  const storage = createMemoryStorage();
  const selections = { ...emptyWorkflowStatuses(), completedStatusIds: ["custom"], mergeTargetStatusId: "custom" };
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
  expect(result.values).toMatchObject({ ...selections, mergeTargetStatusId: "custom" });
  expect(result.groups?.find((group) => group.id === "workflow")?.params[0]).toMatchObject({
    type: "selection",
    multiSelect: true,
    options: [{ id: "custom", icon: "status-done", color: "green" }],
  });
  await saveWorkflowSettings(ctx, { ...result.values, mergeTargetStatusId: "" });
  expect(settings["implementation.adversarialReview"]).toBe(true);
  expect(settings["automation.maxInProgress"]).toBe(2);
  expect(settings["workflow.statuses"]).toEqual({ ...selections, mergeTargetStatusId: null });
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
  expect(await picker()).toMatchObject({ readOnly: false, name: "Reviewer model (Runtime default)" });
  expect(selectedReviewHarness(settings)).toBeUndefined();

  const harness = { harnessId: "codex", model: "example-model", params: { effort: "high" } };
  const chosen = { ...values, "implementation.reviewHarness": harness };
  await saveWorkflowSettings(ctx, chosen);
  expect(selectedReviewHarness(settings)).toEqual(harness);
  expect(await picker()).toMatchObject({ name: "Reviewer model" });
  expect((await queryWorkflowSettings(ctx)).values).toMatchObject({ "implementation.reviewHarness": harness });

  await saveWorkflowSettings(ctx, { ...chosen, "implementation.adversarialReview": false });
  expect(selectedReviewHarness(settings)).toBeUndefined();
  expect((await queryWorkflowSettings(ctx)).values).toMatchObject({
    "implementation.reviewHarness": { harnessId: "" },
  });
  expect(await picker()).toMatchObject({ readOnly: true });
});

test("workflow settings offer project branches and retain a configured branch that is no longer fetched", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      settings: { all: async () => ({ "implementation.defaultTargetBranch": "origin/old-release" }) },
      process: {
        run: async () => ({ exitCode: 0, stdout: "true", stderr: "" }),
        runOrThrow: async () => ({
          exitCode: 0,
          stdout: "origin/main\t\norigin/release\t\norigin/HEAD\trefs/remotes/origin/main\n",
          stderr: "",
        }),
      },
    },
  });
  const result = await queryWorkflowSettings(ctx);
  expect(result.groups?.[0]?.id).toBe("automation");
  const branch = result.groups
    ?.flatMap((group) => group.params)
    .find((param) => param.id === "implementation.defaultTargetBranch");
  expect(branch).toMatchObject({
    type: "selection",
    defaultValue: "origin/old-release",
    options: [
      { id: "origin/main", name: "origin/main" },
      { id: "origin/release", name: "origin/release" },
      { id: "origin/old-release", name: "origin/old-release (unavailable)" },
    ],
  });
});
