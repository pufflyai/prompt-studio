import type { ControlsQueryResult, ControlValue, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { priorityOptions, statusOptions, ziplineTeams } from "../apps/zipline-attributes";
import { milestones, type ZiplineIssue } from "../apps/zipline-data";
import { readIssues } from "../zipline-history";
import { issueResource } from "../zipline-refs";

const toOption = ({ value, label, ...look }: { value: string; label: string; icon: string; color: string }) => ({
  id: value,
  name: label,
  ...look,
});
const lookOf = (issue: ZiplineIssue) => {
  const { icon, color } = statusOptions.find(({ value }) => value === issue.status) ?? statusOptions[0]!;
  return { icon, color };
};
const named = (names: readonly string[]) => names.map((name) => ({ id: name, name }));

export const issueControls = async (
  ctx: Pick<ExtensionContextBase, "storage" | "extensionId" | "projectId">,
  id: string | undefined,
): Promise<ControlsQueryResult> => {
  const issues = await readIssues(ctx);
  const issue = issues.find((item) => item.id === id);
  if (!issue) return { params: [] };
  const { status, priority, assignee, team, milestone, estimate, start, due, dependsOn } = issue;
  return {
    params: [
      { id: "status", type: "selection", name: "Status", defaultValue: status, options: statusOptions.map(toOption) },
      {
        id: "priority",
        type: "selection",
        name: "Priority",
        defaultValue: priority,
        options: priorityOptions.map(toOption),
      },
      {
        id: "assignee",
        type: "selection",
        name: "Assignee",
        defaultValue: assignee,
        options: named([...new Set(issues.map((item) => item.assignee))].sort()),
      },
      { id: "team", type: "selection", name: "Team", defaultValue: team, options: named(ziplineTeams) },
      {
        id: "milestone",
        type: "selection",
        name: "Milestone",
        defaultValue: milestone,
        options: milestones.map(({ id, label }) => ({ id, name: label })),
      },
      { id: "estimate", type: "number", name: "Points", defaultValue: estimate, min: 1, max: 13, step: 1 },
      { id: "start", type: "date", name: "Start", defaultValue: start },
      { id: "due", type: "date", name: "Due", defaultValue: due },
      {
        id: "dependsOn",
        type: "resource",
        name: "Waits for",
        defaultValue: dependsOn,
        multiSelect: true,
        editable: true,
        placeholder: "Nothing",
        options: issues
          .filter((item) => item.id !== issue.id)
          .map((item) => ({ id: item.id, name: item.title, ...lookOf(item), ref: issueResource(item, ctx) })),
      },
    ],
    values: { status, priority, assignee, team, milestone, estimate, start, due, dependsOn },
  };
};

const editable = ["status", "priority", "assignee", "team", "milestone", "estimate", "start", "due", "dependsOn"];
export const issuePatch = (controlId: string, value: ControlValue) => {
  if (!editable.includes(controlId)) throw new Error(`Unknown property: ${controlId}`);
  return { [controlId]: value } as Partial<ZiplineIssue>;
};
