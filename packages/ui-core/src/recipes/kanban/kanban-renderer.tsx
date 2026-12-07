import { KanbanBoard } from "./kanban-board";
import { KanbanList } from "./kanban-list";
import type { KanbanViewProps } from "./kanban-types";

export interface KanbanRendererProps<S extends string = string> extends KanbanViewProps<S> {
  mode: "list" | "board";
  grouped?: boolean;
  manualOrder?: boolean;
}

export const KanbanRenderer = <S extends string>({
  mode,
  grouped = true,
  manualOrder,
  ...view
}: KanbanRendererProps<S>) =>
  mode === "list" ? <KanbanList grouped={grouped} manualOrder={manualOrder} {...view} /> : <KanbanBoard {...view} />;
