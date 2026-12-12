import type { ControlParam, ControlsQueryResult, ControlValueMap, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { saveWorkflowStatusSelections } from "../commands/workflow-statuses";
import { reviewHarnessSetting, savedReviewHarness, unselectedHarness } from "../data/review-harness";
import { readWorkflowStatuses } from "../data/workflow-statuses";

export const workflowSettingsControls = (input: Awaited<ReturnType<typeof readWorkflowStatuses>>) => {
  const { selections, statuses, missingStatusIds } = input;
  const options = [
    ...statuses.map(({ id, name, icon, color }) => ({ id, name, icon: icon ?? "circle", color: color ?? undefined })),
    ...missingStatusIds.map((id) => ({ id, name: `Missing status: ${id}` })),
  ];
  const fields = [
    {
      id: "completedStatusIds",
      name: "Completed statuses",
      description: "Use these statuses for dependency completion and Timeline completion.",
    },
    {
      id: "blockedStatusIds",
      name: "Blocked statuses",
      description: "Use these statuses for blocked notifications and Timeline flags.",
    },
    {
      id: "activeStatusIds",
      name: "Active statuses",
      description: "Use these statuses for Timeline progress. Running sessions determine execution capacity.",
    },
  ] as const;
  const params: ControlParam[] = fields.map((field) => ({
    ...field,
    type: "selection",
    defaultValue: selections[field.id],
    options,
    multiSelect: true,
    searchable: true,
  }));
  return {
    groups: [
      {
        id: "workflow",
        title: "Planner workflow",
        description: "Choose the statuses each feature uses. Renaming a status preserves its selection.",
        params,
      },
    ],
    values: { ...selections },
  } satisfies ControlsQueryResult;
};

const implementationFields = [
  { id: "tickets.deleteLinkedWorkspaces", name: "Delete linked workspaces", type: "boolean", fallback: true },
  { id: "refinement.updateCanvasDesign", name: "Update Canvas design", type: "boolean", fallback: true },
  { id: "implementation.adversarialReview", name: "Adversarial review", type: "boolean", fallback: true },
  { id: "implementation.openPr", name: "Open pull requests", type: "boolean", fallback: true },
  { id: "implementation.defaultTargetBranch", name: "Target branch", type: "text", fallback: "" },
] as const;
export const queryWorkflowSettings = async (ctx: ExtensionContextBase) => {
  const workflow = workflowSettingsControls(await readWorkflowStatuses(ctx));
  const settings = await ctx.settings.all();
  const values: ControlValueMap = {};
  const params: ControlParam[] = implementationFields.map((field) => {
    const stored = settings[field.id];
    if (field.type === "boolean") {
      const value = typeof stored === "boolean" ? stored : field.fallback;
      values[field.id] = value;
      return { id: field.id, name: field.name, type: "boolean", defaultValue: value };
    }
    const value = typeof stored === "string" ? stored : field.fallback;
    values[field.id] = value;
    return { id: field.id, name: field.name, type: "text", defaultValue: value, singleLine: true };
  });
  const reviewHarness = savedReviewHarness(settings);
  values[reviewHarnessSetting] = { ...reviewHarness };
  params.splice(params.findIndex(({ id }) => id === "implementation.adversarialReview") + 1, 0, {
    id: reviewHarnessSetting,
    name: reviewHarness.harnessId ? "Reviewer model" : "Reviewer model (Runtime default)",
    description: "Uses the Runtime default until you select a model. Turning off Adversarial review resets it.",
    type: "harness",
    // Opening this page must not select a model or drop a saved one that is unavailable right now.
    preserveSettings: true,
    // Saving with the review off resets the model, so a selection made then would be lost.
    readOnly: values["implementation.adversarialReview"] === false,
    defaultValue: reviewHarness,
  });
  return {
    groups: [
      {
        id: "implementation",
        title: "Implementation",
        params,
      },
      ...workflow.groups,
    ],
    values: { ...workflow.values, ...values },
  } satisfies ControlsQueryResult;
};
export const saveWorkflowSettings = async (ctx: ExtensionContextBase, values: ControlValueMap) => {
  await saveWorkflowStatusSelections(ctx, {
    completedStatusIds: values.completedStatusIds,
    blockedStatusIds: values.blockedStatusIds,
    activeStatusIds: values.activeStatusIds,
  });
  for (const field of implementationFields) {
    if (values[field.id] !== undefined) await ctx.settings.set(field.id, values[field.id]);
  }
  // The shared picker cannot clear a selection, so turning the review off returns to the Runtime default.
  const reviewHarness =
    values["implementation.adversarialReview"] === false ? { ...unselectedHarness } : values[reviewHarnessSetting];
  if (reviewHarness !== undefined) await ctx.settings.set(reviewHarnessSetting, reviewHarness);
};
