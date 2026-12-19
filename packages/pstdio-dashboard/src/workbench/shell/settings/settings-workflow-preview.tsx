import { HarnessModelPicker, ParamEditor } from "@pstdio/ui/param-editor";
import { useState } from "react";

const workflowStatusOptions = [
  { id: "backlog", name: "Backlog", icon: "status-backlog", color: "gray" },
  { id: "ready", name: "Todo", icon: "status-todo", color: "purple" },
  { id: "in-progress", name: "In Progress", icon: "status-progress", color: "blue" },
  { id: "blocked", name: "Blocked", icon: "status-canceled", color: "red" },
  { id: "in-review", name: "In Review", icon: "status-review", color: "yellow" },
  { id: "done", name: "Done", icon: "status-done", color: "green" },
];

export const SettingsWorkflowPreview = (props: { onChange(value: string): void }) => {
  const [harnessId, setHarnessId] = useState("");
  const [model, setModel] = useState("");
  return (
    <ParamEditor
      variant="settings"
      changeDelay={0}
      renderHarnessControl={(param) => (
        <HarnessModelPicker
          variant="settings"
          label={param.name}
          description={param.description}
          harnesses={[{ id: "codex", name: "Codex" }]}
          models={
            harnessId
              ? [
                  {
                    id: "sample-model",
                    name: "example-provider/very-long-unbroken-model-identifier-with-version-and-build-metadata",
                  },
                ]
              : []
          }
          harnessId={harnessId}
          model={model}
          onHarnessChange={(next) => {
            setHarnessId(next);
            props.onChange(next);
          }}
          onModelChange={(next) => {
            setModel(next);
            props.onChange(next);
          }}
        />
      )}
      groups={[
        {
          id: "automation",
          title: "Automation",
          params: [
            {
              id: "limit",
              name: "Maximum in-progress tickets",
              description:
                "Concurrent ticket limit for automations that use Planner's policy. Set to 0 to pause new automated starts.",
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
              name: "Reviewer model",
              description:
                "Uses the Runtime default until you choose a reviewer harness. Turning off Adversarial review resets it.",
              type: "harness",
              defaultValue: { harnessId: "" },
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
              type: "selection",
              defaultValue: "origin/main",
              searchable: true,
              clearable: true,
              options: [
                { id: "origin/main", name: "origin/main" },
                { id: "origin/release", name: "origin/release" },
              ],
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
              description: "Tickets in these statuses satisfy dependencies and count as complete in milestones.",
              type: "selection",
              multiSelect: true,
              defaultValue: ["done"],
              options: workflowStatusOptions,
            },
            {
              id: "blocked",
              name: "Blocked statuses",
              description: "Tickets in these statuses can trigger blocked notifications and need attention.",
              type: "selection",
              multiSelect: true,
              defaultValue: ["blocked"],
              options: workflowStatusOptions,
            },
            {
              id: "active",
              name: "Active statuses",
              description: "Tickets in these statuses count as work in progress.",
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
