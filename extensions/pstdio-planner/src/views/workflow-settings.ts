import type { ControlParam, ControlsQueryResult, ControlValueMap, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { profileControl } from "../agent-profiles";
import { saveWorkflowStatusSelections } from "../commands/workflow-statuses";
import { isValidMaxInProgress, maxInProgressSetting, resolveMaxInProgress } from "../data/automation-policy";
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
      description: "Tickets in these statuses satisfy dependencies and count as complete in milestones.",
    },
    {
      id: "blockedStatusIds",
      name: "Blocked statuses",
      description: "Tickets in these statuses need attention.",
    },
    {
      id: "activeStatusIds",
      name: "Active statuses",
      description: "Tickets in these statuses count as work in progress.",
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
  {
    id: "tickets.deleteLinkedWorkspaces",
    name: "Delete linked workspaces",
    description:
      "When a ticket is archived or deleted, remove workspaces no active ticket uses, including uncommitted changes.",
    type: "boolean",
  },
  {
    id: "refinement.updateCanvasDesign",
    name: "Update Canvas design",
    description: "Update the Canvas design before completing tickets that add or change UI.",
    type: "boolean",
  },
  {
    id: "implementation.adversarialReview",
    name: "Adversarial review",
    description: "Run an independent review before finishing ticket implementation.",
    type: "boolean",
  },
  {
    id: "implementation.openPr",
    name: "Open pull requests",
    description: "Open a draft pull request when the change is ready and link it to the ticket.",
    type: "boolean",
  },
  {
    id: "implementation.defaultTargetBranch",
    name: "Target branch",
    description: "Remote branch for new work. Leave it empty to use the repository default.",
    type: "text",
  },
] as const;
export const workflowSettingKeys = [
  "workflow.statuses",
  maxInProgressSetting,
  reviewHarnessSetting,
  ...implementationFields.map((field) => field.id),
];

export const queryWorkflowSettings = async (ctx: ExtensionContextBase) => {
  const [workflowStatuses, settings] = await Promise.all([readWorkflowStatuses(ctx), ctx.settings.all()]);
  const workflow = workflowSettingsControls(workflowStatuses);
  const maxInProgress = resolveMaxInProgress(settings[maxInProgressSetting]);
  const values: ControlValueMap = { [maxInProgressSetting]: maxInProgress };
  const params: ControlParam[] = implementationFields.map((field) => {
    const stored = settings[field.id];
    if (field.type === "boolean") {
      const value = typeof stored === "boolean" ? stored : true;
      values[field.id] = value;
      return { ...field, defaultValue: value };
    }
    const value = typeof stored === "string" ? stored : "";
    values[field.id] = value;
    return { ...field, defaultValue: value, singleLine: true };
  });
  const reviewHarness = savedReviewHarness(settings);
  const picker = await profileControl(ctx, reviewHarness);
  const custom = "harnessId" in reviewHarness ? reviewHarness : unselectedHarness;
  values[reviewHarnessSetting] = { ...custom };
  if (picker) values.profileId = picker.defaultValue;
  const readOnly = values["implementation.adversarialReview"] === false;
  params.splice(
    params.findIndex(({ id }) => id === "implementation.adversarialReview") + 1,
    0,
    ...(picker ? [{ ...picker, name: "Reviewer model", readOnly }] : []),
    {
      id: reviewHarnessSetting,
      name: picker ? "Custom harness and model" : "Reviewer model",
      description:
        "Uses the Runtime default until you choose a reviewer harness. Turning off Adversarial review resets it.",
      type: "harness",
      // Opening this page must not select a model or drop a saved one that is unavailable right now.
      preserveSettings: true,
      ...(picker && "checkHarnesses" in ctx.sessions && { enabledBySelection: { id: picker.id, value: "custom" } }),
      // Saving with the review off resets the model, so a selection made then would be lost.
      readOnly: values["implementation.adversarialReview"] === false,
      defaultValue: custom,
    },
  );
  return {
    groups: [
      {
        id: "automation",
        title: "Automation",
        params: [
          {
            id: maxInProgressSetting,
            name: "Maximum in-progress tickets",
            description:
              "Concurrent ticket limit for automations that use Planner's policy. Set to 0 to pause new automated starts.",
            type: "number",
            min: 0,
            step: 1,
            defaultValue: maxInProgress,
          },
        ],
      },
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
  const maxInProgress = values[maxInProgressSetting];
  if (maxInProgress !== undefined && !isValidMaxInProgress(maxInProgress))
    throw new Error("Enter a whole number of in-progress tickets, 0 or greater.");
  await saveWorkflowStatusSelections(ctx, {
    completedStatusIds: values.completedStatusIds,
    blockedStatusIds: values.blockedStatusIds,
    activeStatusIds: values.activeStatusIds,
  });
  if (maxInProgress !== undefined) await ctx.settings.set(maxInProgressSetting, maxInProgress);
  for (const field of implementationFields) {
    if (values[field.id] !== undefined) await ctx.settings.set(field.id, values[field.id]);
  }
  // The shared picker cannot clear a selection, so turning the review off returns to the Runtime default.
  const chosen =
    typeof values.profileId === "string" && values.profileId !== "custom"
      ? { profileId: values.profileId }
      : values[reviewHarnessSetting];
  const reviewHarness = values["implementation.adversarialReview"] === false ? { ...unselectedHarness } : chosen;
  if (reviewHarness !== undefined) await ctx.settings.set(reviewHarnessSetting, reviewHarness);
};
