import { l10n } from "@pstdio/sdk/extensions";
import { composeTreeActions, TreeAction } from "@pstdio/sdk/extensions/components";
import { workspaceCommands } from "./refs";
export const workspaceRowActions = () =>
  composeTreeActions(
    <TreeAction
      id="create-workspace"
      label={l10n("action.create", "Create workspace")}
      icon="plus"
      command={workspaceCommands.create}
    />,
  );

import type { WorkspaceFileEntry } from "@pstdio/sdk/api";
import { type TreeAction as TreeCommand, workbenchCommands } from "@pstdio/sdk/extensions";
import { composeGroupActions, NavigationAction } from "@pstdio/sdk/extensions/components";

export const deviceGroupActions = () =>
  composeGroupActions(
    <NavigationAction
      id="create"
      label={l10n("action.create", "Create workspace")}
      action={{ kind: "command", target: { command: workspaceCommands.create } }}
    />,
  );

export const createAction = (parent: string, directory = false): TreeCommand => ({
  id: directory ? "create-directory" : "create-file",
  label: directory ? "New folder" : "New file",
  icon: directory ? "folder-plus" : "file-plus-2",
  command: directory ? workspaceCommands.createDirectory : workspaceCommands.createFile,
  params: { parent },
  input: { name: { type: "text", label: directory ? "Folder name" : "File name", required: true } },
  inputPresentation: { kind: "inline", field: "name", placement: "child" },
});

const absolutePath = (root: string, path: string) => {
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[/\\]+$/, "")}${separator}${path.split("/").join(separator)}`;
};

export const fileRowActions = (entry: WorkspaceFileEntry, writable: boolean, root?: string | null) => {
  const directory = entry.type === "directory";
  return composeTreeActions(
    <>
      {directory && writable && (
        <>
          <TreeAction {...createAction(entry.path)} />
          <TreeAction {...createAction(entry.path, true)} />
        </>
      )}
      {root ? (
        <TreeAction id="copy-path" label="Copy path" icon="copy" copyText={absolutePath(root, entry.path)} />
      ) : null}
      <TreeAction id="copy-relative" label="Copy relative path" icon="copy" copyText={entry.path} />
      <TreeAction
        id="reveal"
        label="Reveal in Finder"
        icon="folder-open"
        command={workbenchCommands.revealWorkspaceEntry}
        params={{ path: entry.path }}
        when="workbench.desktop.canRevealFiles"
      />
      {writable && (
        <>
          <TreeAction
            id="rename"
            label="Rename"
            icon="pencil"
            command={workspaceCommands.renameEntry}
            params={{ path: entry.path, name: entry.name }}
            input={{ name: { type: "text", label: directory ? "Folder name" : "File name", required: true } }}
            inputPresentation={{ kind: "inline", field: "name", placement: "replace" }}
          />
          <TreeAction
            id="delete"
            label={directory ? "Delete folder" : "Delete file"}
            icon="trash-2"
            command={workspaceCommands.deleteEntry}
            params={{ path: entry.path }}
          />
        </>
      )}
    </>,
  );
};
