import { l10n } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
import { cleanupBoardCommand } from "./commands/cleanup-board";
export const ticketTabActions = () =>
  composeTabActions(
    <ActionGroup id="tickets">
      <NavigationAction
        id="cleanup-board"
        label={l10n("commands.cleanupBoard.title", "Cleanup board")}
        icon="sparkles"
        action={{ kind: "command", target: { command: cleanupBoardCommand.ref } }}
      />
    </ActionGroup>,
  );
