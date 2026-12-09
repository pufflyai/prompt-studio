import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { statusesCollection } from "../data/collections";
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
  expect(settings["workflow.statuses"]).toEqual({ ...selections, mergeTargetStatusId: null });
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
