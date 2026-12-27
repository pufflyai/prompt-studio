import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { type CommandRef, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { openInIsolationCommand, stopIsolationCommand } from "./isolation-commands";

export const renderRuns = <V extends ViewContribution>(source: V, view: ViewRef, openInVscode: CommandRef) =>
  renderView(source, (body) => (
    <>
      <Action command={openInVscode} subject={workbenchResourceKinds.workspace} label="Open in VS Code" icon="code" />
      <Action
        command={openInIsolationCommand.ref}
        subject={workbenchResourceKinds.workspace}
        label="Open in isolation"
        icon="container"
      />
      <Action
        command={stopIsolationCommand.ref}
        subject={workbenchResourceKinds.workspace}
        label="Stop isolation"
        icon="square"
      />
      <Panel id="run-options" view={view} side="right" />
      {body}
    </>
  ));
