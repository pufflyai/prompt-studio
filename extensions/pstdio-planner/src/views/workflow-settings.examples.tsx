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
const empty = workflowSettingsControls({ selections: emptyWorkflowStatuses(), statuses: [], missingStatusIds: [] });
export const WorkflowSettings = ({ preset }: { preset: string }) => {
  const settings = { Defaults: defaults, Custom: controls, Empty: empty }[preset] ?? defaults;
  return (
    <ParamEditor key={preset} groups={settings.groups} defaultValues={preset === "Empty" ? {} : settings.values} />
  );
};
