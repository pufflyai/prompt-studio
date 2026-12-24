import type { ViewContribution } from "@pstdio/sdk/extensions";
import { l10n, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, renderView } from "@pstdio/sdk/extensions/components";
import { openWorkspaceTerminal } from "./terminal";

export const renderTerminal = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        command={openWorkspaceTerminal.ref}
        subject={workbenchResourceKinds.workspace}
        label={l10n("terminal.open", "Open terminal")}
        icon="square-terminal"
        when={{
          metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
        }}
      />
      {body}
    </>
  ));
