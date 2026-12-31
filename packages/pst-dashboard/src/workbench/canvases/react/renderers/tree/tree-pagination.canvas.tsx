import { frame, variants } from "../../../example-frame";
import * as TreePaginationExamples from "./tree-pagination.examples";
import * as TreeSessionPinningExamples from "./tree-session-pinning.examples";
import * as TreeWorkspaceSelectionExamples from "./tree-workspace-selection.examples";

export default { title: "Product/Workbench/Navigation/Tree/Sessions and workspaces" };

export const InfiniteHistory = {
  name: "Session history",
  ...frame(TreePaginationExamples.default, TreePaginationExamples.InfiniteHistory),
};

export const PinSessions = {
  name: "Pinned sessions",
  ...variants(TreeSessionPinningExamples.default, {
    "Pin sessions": TreeSessionPinningExamples.PinSessions,
    "Reorder pinned": TreeSessionPinningExamples.ReorderPinned,
    "Drag out to unpin": TreeSessionPinningExamples.DragOutToUnpin,
    "Session widget keyboard": TreeSessionPinningExamples.SessionWidgetKeyboard,
  }),
};

export const TicketContext = {
  name: "Workspace selection",
  ...variants(TreeWorkspaceSelectionExamples.default, {
    "Ticket context": TreeWorkspaceSelectionExamples.TicketContext,
    "Project files": TreeWorkspaceSelectionExamples.ProjectFiles,
  }),
};
