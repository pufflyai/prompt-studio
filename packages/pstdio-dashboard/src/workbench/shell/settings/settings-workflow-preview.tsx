import { ParamEditor } from "@pstdio/ui/param-editor";

const workflowStatusOptions = [
  { id: "backlog", name: "Backlog", icon: "status-backlog", color: "gray" },
  { id: "ready", name: "Todo", icon: "status-todo", color: "purple" },
  { id: "in-progress", name: "In Progress", icon: "status-progress", color: "blue" },
  { id: "blocked", name: "Blocked", icon: "status-canceled", color: "red" },
  { id: "in-review", name: "In Review", icon: "status-review", color: "yellow" },
  { id: "done", name: "Done", icon: "status-done", color: "green" },
];

export const SettingsWorkflowPreview = (props: { onChange(value: string): void }) => {
  return (
    <ParamEditor
      changeDelay={0}
      groups={[
        {
          id: "automation",
          title: "Automation",
          params: [
            {
              id: "limit",
              name: "Maximum in-progress tickets",
              description: "How many tickets automations may work on at once. Set to 0 to pause new automated work.",
              type: "number",
              min: 0,
              defaultValue: 8,
            },
          ],
        },
        {
          id: "implementation",
          title: "Implementation",
          params: [
            {
              id: "delete-workspaces",
              name: "Delete linked workspaces",
              description: "Delete workspaces when an archived or deleted ticket was their last active ticket.",
              type: "boolean",
              defaultValue: true,
            },
            {
              id: "canvas",
              name: "Update Canvas design",
              description: "Update the Canvas design before completing tickets that add or change UI.",
              type: "boolean",
              defaultValue: true,
            },
            {
              id: "review",
              name: "Adversarial review",
              description: "Run an independent review before finishing ticket implementation.",
              type: "boolean",
              defaultValue: true,
            },
            {
              id: "reviewer",
              name: "Reviewer model (Runtime default)",
              description: "Choose an agent and model for the review. Turning off Adversarial review resets it.",
              type: "selection",
              defaultValue: "",
              placeholder: "Select model",
              options: [{ id: "sample-model", name: "Sample model" }],
            },
            {
              id: "open-pr",
              name: "Open pull requests",
              description: "Open a draft pull request when the change is ready and link it to the ticket.",
              type: "boolean",
              defaultValue: true,
            },
            {
              id: "branch",
              name: "Target branch",
              description: "Remote branch for new work. Leave it empty to use the repository default.",
              type: "text",
              singleLine: true,
              defaultValue: "",
            },
          ],
        },
        {
          id: "workflow",
          title: "Planner workflow",
          params: [
            {
              id: "done",
              name: "Completed statuses",
              description: "Tickets in these statuses satisfy dependencies and count as complete in the Timeline.",
              type: "selection",
              multiSelect: true,
              defaultValue: ["done"],
              options: workflowStatusOptions,
            },
            {
              id: "blocked",
              name: "Blocked statuses",
              description: "Tickets in these statuses can trigger blocked notifications and Timeline flags.",
              type: "selection",
              multiSelect: true,
              defaultValue: ["blocked"],
              options: workflowStatusOptions,
            },
            {
              id: "active",
              name: "Active statuses",
              description: "Tickets in these statuses count as active in the Timeline.",
              type: "selection",
              multiSelect: true,
              defaultValue: ["in-progress", "in-review"],
              options: workflowStatusOptions,
            },
          ],
        },
      ]}
      onChange={(_id, next) => props.onChange(String(next))}
    />
  );
};
