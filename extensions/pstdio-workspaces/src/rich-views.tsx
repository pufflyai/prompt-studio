import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { l10n, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, Filters, Panel, renderView, Spacer, Views } from "@pstdio/sdk/extensions/components";
import { showDelete, showRename } from "./actions";
import { open, openHistory, openSession } from "./navigation";

const mutableWhen = {
  metadata: { workspaceReadOnly: false, workspaceIsDefault: false },
};

import { workspaceCommands } from "./refs";
export const renderWorkspaces = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Filters />
      <Views />
      <Spacer />
      <Action
        subject="view"
        variant="primary"
        label={l10n("action.create", "Create workspace")}
        icon="plus"
        command={workspaceCommands.create}
      />
      {body}
    </>
  ));
export const renderFiles = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Action
        command={showDelete.ref}
        subject={workbenchResourceKinds.workspace}
        icon="trash-2"
        when={{ ...mutableWhen, metadata: { ...mutableWhen.metadata, workspaceSupportsDelete: true } }}
      />
      <Action command={showRename.ref} subject={workbenchResourceKinds.workspace} icon="pencil" when={mutableWhen} />
      <Action command={open.ref} subject={workbenchResourceKinds.workspace} icon="folder-open" />
      <Action
        command={openSession.ref}
        subject={workbenchResourceKinds.workspace}
        icon="message-square"
        when={{ metadata: { workspaceReadOnly: false } }}
      />
      <Action
        command={openHistory.ref}
        subject={workbenchResourceKinds.workspace}
        icon="history"
        when={{ metadata: { workspaceReadOnly: true } }}
      />
      <Panel id="file-tree" defaultOpen view={view} side="left" />
      {body}
    </>
  ));
