import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { DEFAULT_STATUSES } from "../data/seed";
import { defaultWorkflowStatuses, emptyWorkflowStatuses } from "../data/workflow-statuses";
import { workflowSettingsControls } from "./workflow-settings";

const defaults = workflowSettingsControls({
  selections: defaultWorkflowStatuses(),
  statuses: DEFAULT_STATUSES,
  missingStatusIds: [],
});
const controls = workflowSettingsControls({
  selections: {
    ...emptyWorkflowStatuses(),
    completedStatusIds: ["shipped"],
    blockedStatusIds: ["waiting"],
    activeStatusIds: ["building"],
  },
  statuses: [
    { ...DEFAULT_STATUSES[5]!, id: "shipped", name: "Delivered", sortOrder: 2, icon: "status-done", color: "green" },
    {
      ...DEFAULT_STATUSES[3]!,
      id: "waiting",
      name: "Needs a decision",
      sortOrder: 1,
      icon: "status-canceled",
      color: "orange",
    },
    { ...DEFAULT_STATUSES[2]!, id: "building", name: "Building", sortOrder: 0, icon: "status-progress", color: "blue" },
  ],
  missingStatusIds: [],
});
const meta: CanvasMeta<typeof ParamEditor> = {
  title: "Extensions/Planner/Workflow settings",
  component: ParamEditor,
  args: { variant: "settings", groups: defaults.groups, defaultValues: defaults.values },
};
export default meta;
type Story = CanvasFrame<typeof ParamEditor>;
export const DefaultStatuses: Story = {
  id: "extensions-planner-workflow-settings--default-statuses",
};
export const CurrentStatuses: Story = {
  id: "extensions-planner-workflow-settings--current-statuses",
  args: { variant: "settings", groups: controls.groups, defaultValues: controls.values },
};
export const EmptyChoices: Story = {
  id: "extensions-planner-workflow-settings--empty-choices",
  args: {
    groups: workflowSettingsControls({ selections: emptyWorkflowStatuses(), statuses: [], missingStatusIds: [] })
      .groups,
    defaultValues: {},
  },
};
