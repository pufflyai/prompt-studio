import type { ViewRef } from "@pstdio/sdk/extensions";
import { workbenchResourceKinds, workspaceSlots } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";
import { showDelete, showRename } from "./actions";
import { open, openHistory, openSession } from "./navigation";

const mutableWhen = {
  resourceType: [workbenchResourceKinds.workspace],
  metadata: { workspaceReadOnly: false, workspaceIsDefault: false },
};

export const createSurface = (owner: ViewRef, view: ViewRef) =>
  composeSurface(
    <>
      <Action
        command={showDelete.ref}
        slot={workspaceSlots.headerOverflow}
        icon="trash-2"
        when={{ ...mutableWhen, metadata: { ...mutableWhen.metadata, workspaceSupportsDelete: true } }}
      />
      <Action command={showRename.ref} slot={workspaceSlots.headerOverflow} icon="pencil" when={mutableWhen} />
      <Action
        command={open.ref}
        slot={workspaceSlots.headerOverflow}
        icon="folder-open"
        when={{ resourceType: [workbenchResourceKinds.workspace] }}
      />
      <Action
        command={openSession.ref}
        slot={workspaceSlots.headerOverflow}
        icon="message-square"
        when={{ resourceType: [workbenchResourceKinds.workspace], metadata: { workspaceReadOnly: false } }}
      />
      <Action
        command={openHistory.ref}
        slot={workspaceSlots.headerOverflow}
        icon="history"
        when={{ resourceType: [workbenchResourceKinds.workspace], metadata: { workspaceReadOnly: true } }}
      />
      <ViewPanel id="file-tree" owner={owner} view={view} side="left" />
    </>,
  );
