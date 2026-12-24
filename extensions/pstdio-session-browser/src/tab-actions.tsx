import { l10n } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
import { newInViewer, switchConversation } from "./navigation";
export const sessionTabActions = () =>
  composeTabActions(
    <ActionGroup id="sessions" label={l10n("sessions.title", "Sessions")}>
      <NavigationAction
        id="new-session"
        label={l10n("commands.new", "New session")}
        icon="message-circle"
        action={{ kind: "command", target: { command: newInViewer.ref } }}
      />
      <NavigationAction
        id="switch-session"
        label={l10n("commands.switch", "Switch session")}
        icon="search"
        action={{ kind: "command", target: { command: switchConversation.ref } }}
      />
    </ActionGroup>,
  );
