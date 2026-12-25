import type { AttributeDescriptor } from "@pstdio/ui/kanban-renderer";
import { type IssuePriority, type IssueStatus, milestones } from "./zipline-data";

export const ziplineStatuses = [
  "Backlog",
  "In progress",
  "In review",
  "Done",
] as const satisfies readonly IssueStatus[];
export const ziplinePriorities = ["High", "Medium", "Low"] as const satisfies readonly IssuePriority[];
export const ziplineTeams = ["Product", "Platform", "Design", "Growth"] as const;

export const statusOptions = [
  { value: "Backlog", label: "Backlog", color: "gray", icon: "status-backlog" },
  { value: "In progress", label: "In progress", color: "purple", icon: "status-progress" },
  { value: "In review", label: "In review", color: "blue", icon: "status-review" },
  { value: "Done", label: "Done", color: "green", icon: "status-done" },
];
export const priorityOptions = [
  { value: "High", label: "High", color: "red", icon: "level-high" },
  { value: "Medium", label: "Medium", color: "orange", icon: "level-mid" },
  { value: "Low", label: "Low", color: "gray", icon: "level-low" },
];

export const ziplineAttributes = [
  { id: "id", label: "ID", type: { kind: "string" }, displayable: true },
  {
    id: "status",
    label: "Status",
    type: { kind: "enum", options: statusOptions },
    filterable: true,
    groupable: true,
    sortable: true,
    editable: true,
  },
  {
    id: "priority",
    label: "Priority",
    type: { kind: "enum", options: priorityOptions },
    filterable: true,
    sortable: true,
    displayable: true,
  },
  {
    id: "team",
    label: "Team",
    type: { kind: "enum", options: ziplineTeams.map((team) => ({ value: team, label: team })) },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  {
    id: "milestone",
    label: "Milestone",
    type: { kind: "enum", options: milestones.map(({ id, label }) => ({ value: id, label })) },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  { id: "assignee", label: "Assignee", type: { kind: "user" }, filterable: true, displayable: true },
  { id: "due", label: "Due", type: { kind: "date" }, sortable: true, displayable: true },
] satisfies AttributeDescriptor[];
