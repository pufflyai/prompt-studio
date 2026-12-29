import { extendResourceKind, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { showDelete, showRename } from "./actions";
import { open, openHistory, openSession } from "./navigation";

const mutable = { workspaceReadOnly: false, workspaceIsDefault: false };

export const workspaceActions = extendResourceKind({
  kind: workbenchResourceKinds.workspace,
  actions: [
    { command: showDelete.ref, icon: "trash-2", when: { metadata: { ...mutable, workspaceSupportsDelete: true } } },
    { command: showRename.ref, icon: "pencil", when: { metadata: mutable } },
    { command: open.ref, icon: "folder-open" },
    { command: openSession.ref, icon: "message-square", when: { metadata: { workspaceReadOnly: false } } },
    { command: openHistory.ref, icon: "history", when: { metadata: { workspaceReadOnly: true } } },
  ],
});
