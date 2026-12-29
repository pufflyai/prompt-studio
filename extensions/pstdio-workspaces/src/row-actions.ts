import type { WorkspaceFileEntry } from "@pstdio/sdk/api";
import { l10n, type TreeAction, workbenchCommands } from "@pstdio/sdk/extensions";
import { workspaceCommands } from "./refs";

export const createWorkspaceAction = {
  id: "create-workspace",
  label: l10n("action.create", "Create workspace"),
  icon: "plus",
  command: workspaceCommands.create,
};

export const createAction = (parent: string, directory = false): TreeAction => ({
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

export const fileActions = (entry: WorkspaceFileEntry, writable: boolean, root?: string | null): TreeAction[] => {
  const directory = entry.type === "directory";
  const actions: TreeAction[] = [];
  if (directory && writable) actions.push(createAction(entry.path), createAction(entry.path, true));
  if (root)
    actions.push({ id: "copy-path", label: "Copy path", icon: "copy", copyText: absolutePath(root, entry.path) });
  actions.push(
    { id: "copy-relative", label: "Copy relative path", icon: "copy", copyText: entry.path },
    {
      id: "reveal",
      label: "Reveal in Finder",
      icon: "folder-open",
      command: workbenchCommands.revealWorkspaceEntry,
      params: { path: entry.path },
      when: "workbench.desktop.canRevealFiles",
    },
  );
  if (writable)
    actions.push(
      {
        id: "rename",
        label: "Rename",
        icon: "pencil",
        command: workspaceCommands.renameEntry,
        params: { path: entry.path, name: entry.name },
        input: { name: { type: "text", label: directory ? "Folder name" : "File name", required: true } },
        inputPresentation: { kind: "inline", field: "name", placement: "replace" },
      },
      {
        id: "delete",
        label: directory ? "Delete folder" : "Delete file",
        icon: "trash-2",
        command: workspaceCommands.deleteEntry,
        params: { path: entry.path },
      },
    );
  return actions;
};
