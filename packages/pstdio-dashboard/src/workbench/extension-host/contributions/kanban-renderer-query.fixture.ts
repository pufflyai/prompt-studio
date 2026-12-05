import type { KanbanRendererQueryState } from "../../model";

export const queryState: KanbanRendererQueryState = {
  settings: {
    viewMode: "board",
    columnGrouping: "status",
    rowGrouping: "none",
    displayProperties: [],
  },
  filter: { conjunction: "and", rules: [] },
  sorts: [],
};
