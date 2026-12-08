import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { Signal } from "../../components/status-label";

export interface KanbanStage<S extends string = string> {
  id: S;
  label: string;
  Icon?: LucideIcon;
  tone?: Signal;
}

export interface KanbanItem<S extends string = string> {
  id: string;
  title: string;
  stage: S;
  priority?: string;
  priorityTone?: Signal;
  owner?: string;
}

export interface KanbanPlacement {
  targetId: string;
  edge: "before" | "after";
}

export interface KanbanPage {
  count?: number;
  cursor?: string;
  loading?: boolean;
  onLoadMore?: () => void;
}

export interface KanbanViewProps<S extends string = string> {
  stages: readonly KanbanStage<S>[];
  items: KanbanItem<S>[];
  selected?: string;
  showPriority?: boolean;
  showOwner?: boolean;
  groupByPriority?: boolean;
  page?: KanbanPage;
  stagePages?: Readonly<Partial<Record<S, KanbanPage>>>;
  ItemDetails?: ComponentType<{ item: KanbanItem<S> }>;
  onSelect: (id: string) => void;
  onMove: (id: string, stage: S, placement?: KanbanPlacement) => void;
}

export const moveKanbanItem = <S extends string, T extends KanbanItem<S> = KanbanItem<S>>(
  items: (KanbanItem<S> & T)[],
  id: string,
  stage: NoInfer<S>,
  placement?: KanbanPlacement,
) => {
  const item = items.find((item) => item.id === id);
  if (!item || (item.stage === stage && !placement) || placement?.targetId === id) return items;
  if (!placement) return items.map((record) => (record.id === id ? { ...record, stage } : record));
  const result = items.filter((record) => record.id !== id);
  const targetIndex = result.findIndex((record) => record.id === placement.targetId);
  if (targetIndex < 0) return items;
  result.splice(targetIndex + Number(placement.edge === "after"), 0, item.stage === stage ? item : { ...item, stage });
  return result.every((record, index) => record === items[index]) ? items : result;
};
