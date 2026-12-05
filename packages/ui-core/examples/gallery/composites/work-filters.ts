import { type FilterField, filterOptions } from "@pstdio/ui-core/components";
import { CircleDot, Flag, UserRound } from "lucide-react";
import { stages, type WorkItem } from "./kanban-data";

export const workFilterFields = (items: WorkItem[]): FilterField[] => [
  {
    id: "status",
    label: "Status",
    icon: CircleDot,
    options: stages.map(({ id, label }) => ({ id, label, count: items.filter((item) => item.stage === id).length })),
  },
  { id: "owner", label: "Owner", icon: UserRound, options: filterOptions(items.map(({ owner }) => owner)) },
  { id: "priority", label: "Priority", icon: Flag, options: filterOptions(items.map(({ priority }) => priority)) },
];

export const workFilterRecord = ({ stage, owner, priority }: WorkItem) => ({ status: stage, owner, priority });
