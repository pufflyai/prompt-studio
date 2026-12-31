import { l10n } from "@pstdio/sdk/extensions";
import { workspaceCommands } from "./refs";
export const createWorkspaceAction = {
  id: "create-workspace",
  label: l10n("action.create", "Create workspace"),
  icon: "plus",
  command: workspaceCommands.create,
};
