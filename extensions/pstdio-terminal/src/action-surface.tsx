import { l10n, workbenchResourceKinds, workspaceSlots } from "@pstdio/sdk/extensions";
import { Action, composeSurface } from "@pstdio/sdk/extensions/components";
import { openWorkspaceTerminal } from "./terminal";

export const surface = composeSurface(
  <Action
    command={openWorkspaceTerminal.ref}
    slot={workspaceSlots.headerOverflow}
    label={l10n("terminal.open", "Open terminal")}
    icon="square-terminal"
    when={{
      resourceType: [workbenchResourceKinds.workspace],
      metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
    }}
  />,
);
