import { l10n, params, type TreeAction } from "@pstdio/sdk/extensions";
import { createNoteCommand, renameNoteCommand } from "./commands";
import { createFolderCommand, deleteFolderCommand, renameFolderCommand } from "./folder-commands";
import type { listFolders } from "./folders";

type Folder = Awaited<ReturnType<typeof listFolders>>[number];

const noteTitleInput = { label: l10n("params.title", "Title") };

export const newNoteAction = (writable: boolean, folderId?: string): TreeAction => ({
  id: "create",
  label: l10n("tree.actions.createNote", "New note"),
  icon: "plus",
  command: createNoteCommand.ref,
  disabled: !writable,
  params: { folderId },
});

export const newNamedNoteAction = (writable: boolean, folderId?: string): TreeAction => ({
  ...newNoteAction(writable, folderId),
  input: { title: params.text(noteTitleInput) },
  inputPresentation: { kind: "inline", field: "title", placement: "child" },
});

export const renameNoteAction = (noteId: string, writable: boolean): TreeAction => ({
  id: "rename-note",
  label: l10n("tree.actions.renameNote", "Rename note"),
  icon: "pencil",
  command: renameNoteCommand.ref,
  disabled: !writable,
  params: { noteId },
  input: { title: params.text({ ...noteTitleInput, required: true }) },
  inputPresentation: { kind: "inline", field: "title", placement: "replace" },
});

export const newFolderAction = (writable: boolean): TreeAction => ({
  id: "create-folder",
  label: l10n("tree.actions.createFolder", "New folder"),
  icon: "folder-plus",
  command: createFolderCommand.ref,
  disabled: !writable,
  input: { title: params.text({ label: l10n("params.folderName", "Folder name"), required: true }) },
  inputPresentation: { kind: "inline", field: "title", placement: "child" },
  submitLabel: "Create",
});

export const folderActions = (folder: Folder, writable: boolean) => {
  const actions: TreeAction[] = [
    {
      id: "rename-folder",
      label: l10n("tree.actions.renameFolder", "Rename folder"),
      icon: "pencil",
      command: renameFolderCommand.ref,
      disabled: !writable,
      params: { folderId: folder.id },
      input: {
        title: params.text({
          label: l10n("params.folderName", "Folder name"),
          required: true,
          defaultValue: folder.title,
        }),
      },
      inputPresentation: { kind: "inline", field: "title", placement: "replace" },
      submitLabel: "Rename",
    },
    {
      id: "delete-folder",
      label: l10n("tree.actions.deleteFolder", "Remove folder (keep notes)"),
      icon: "trash",
      command: deleteFolderCommand.ref,
      disabled: !writable,
      params: { folderId: folder.id },
    },
  ];
  return actions;
};
