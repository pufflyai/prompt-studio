import type { AttributeDescriptor } from "@pstdio/ui/kanban-renderer";

export const ziplineStatuses = ["Backlog", "In progress", "Done"] as const;
export const ziplinePriorities = ["High", "Medium", "Low"] as const;

export const ziplineAttributes: AttributeDescriptor[] = [
  { id: "id", label: "ID", type: { kind: "string" }, displayable: true },
  {
    id: "status",
    label: "Status",
    type: {
      kind: "enum",
      options: [
        { value: "Backlog", label: "Backlog", color: "gray", icon: "circle" },
        { value: "In progress", label: "In progress", color: "purple", icon: "circle-dot" },
        { value: "Done", label: "Done", color: "green", icon: "circle-check" },
      ],
    },
    filterable: true,
    groupable: true,
    sortable: true,
    editable: true,
  },
  {
    id: "priority",
    label: "Priority",
    type: { kind: "enum", options: ziplinePriorities.map((value) => ({ value, label: value })) },
    filterable: true,
    sortable: true,
    displayable: true,
  },
  {
    id: "team",
    label: "Team",
    type: {
      kind: "enum",
      options: ["Product", "Platform", "Design", "Growth"].map((team) => ({ value: team, label: team })),
    },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  { id: "assignee", label: "Assignee", type: { kind: "user" }, filterable: true, groupable: true, displayable: true },
];
