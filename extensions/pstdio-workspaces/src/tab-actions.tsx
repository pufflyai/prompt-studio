import { l10n } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
import { workspaceCommands } from "./refs";
export const workspaceTabActions = () =>
  composeTabActions(
    <ActionGroup id="workspaces">
      <NavigationAction
        id="create-workspace"
        label={l10n("action.create", "Create workspace")}
        icon="plus"
        action={{ kind: "command", target: { command: workspaceCommands.create } }}
      />
    </ActionGroup>,
  );
