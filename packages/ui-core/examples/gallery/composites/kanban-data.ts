import type { KanbanItem, KanbanStage } from "@pstdio/ui-core/components";
import { Circle, CircleDot, Eye } from "lucide-react";

export const stages = [
  { id: "queued", label: "Queued", Icon: Circle, tone: "neutral" },
  { id: "running", label: "Running", Icon: CircleDot, tone: "info" },
  { id: "review", label: "Review", Icon: Eye, tone: "review" },
] as const satisfies readonly KanbanStage[];

export type Stage = (typeof stages)[number];
export type StageId = Stage["id"];

export type WorkItem = KanbanItem<StageId> & { owner: string; priority: string };

export const initialWork: WorkItem[] = [
  { id: "draft-system-prompt", title: "Draft system prompt", stage: "queued", priority: "Normal", owner: "Ari" },
  {
    id: "run-eval",
    title: "Run evaluation suite",
    stage: "running",
    priority: "High",
    priorityTone: "danger",
    owner: "Jordan",
  },
  { id: "review-copy", title: "Review generated copy", stage: "review", priority: "Normal", owner: "Mira" },
  {
    id: "merge-notes",
    title: "Merge handoff notes",
    stage: "review",
    priority: "High",
    priorityTone: "danger",
    owner: "Ari",
  },
];
