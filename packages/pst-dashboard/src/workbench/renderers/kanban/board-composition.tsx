import { BoardCardBody, BoardFrame, type BoardProps } from "@pstdio/ui/kanban-renderer";
import type { RegisteredKanbanRendererContribution } from "../../model";

type Composition = Pick<BoardProps, "hideToolbar" | "children" | "renderCard">;

/** Only named parts cross the extension boundary. The React elements and event handlers stay local. */
export const boardComposition = ({
  layout,
  hideToolbar,
}: Pick<RegisteredKanbanRendererContribution, "layout" | "hideToolbar">): Composition => {
  if (!layout) return { hideToolbar };
  return {
    hideToolbar,
    children: (parts) => <BoardFrame parts={parts} toolbarPosition={layout.toolbar} />,
    renderCard: (_row, _body, parts) => <BoardCardBody parts={parts} order={layout.card} />,
  };
};
