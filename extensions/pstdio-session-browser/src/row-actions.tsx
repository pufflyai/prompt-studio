import { l10n } from "@pstdio/sdk/extensions";
import { composeTreeActions, TreeAction } from "@pstdio/sdk/extensions/components";
import { pinSession } from "./session-pins";
export const sessionRowActions = (sessionId: string, pinned: boolean) =>
  composeTreeActions(
    <TreeAction
      id="pin"
      label={pinned ? l10n("commands.unpin", "Unpin session") : l10n("commands.pin", "Pin session")}
      icon={pinned ? "pin-off" : "pin"}
      command={pinSession.ref}
      params={{ sessionId, pinned: !pinned }}
    />,
  );
