import {
  artifactChanged,
  defineNavigationTree,
  defineView,
  l10n,
  viewDataEvents,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { notesFileAccess } from "./file-access";
import { listFolders } from "./folders";
import { documents } from "./mounts";
import { moveTreeNote } from "./note-movement";
import { listNotes, type NotesMount } from "./notes";
import { noteResource, notesChanged, notesMount, noteTarget } from "./pages";
import { folderActions, newFolderAction, newNamedNoteAction, newNoteAction, renameNoteAction } from "./tree-actions";

const listNoteTree = async (mount: NotesMount) => {
  const files = await mount.list();
  return Promise.all([listNotes(mount, files), listFolders(mount, files)]);
};

export const notesTree = defineView({
  id: "note-list",
  title: l10n("views.noteList", "Notes"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[notesChanged, artifactChanged(documents), viewDataEvents.workspacesChanged]}
        onMove={async (ctx, { source, target, position }) => {
          if (!(await notesFileAccess(ctx)).writable) throw new Error("Notes are read-only.");
          if (!target) return;
          await moveTreeNote(notesMount(ctx), source.id, target.id, position);
          await ctx.events.emit(notesChanged, { noteId: source.id });
        }}
        body={async (ctx) => {
          const { readable, writable } = await notesFileAccess(ctx);
          const [notes, folders] = readable ? await listNoteTree(notesMount(ctx)) : [[], []];
          const noteNode = (note: (typeof notes)[number]) => ({
            id: note.id,
            label: note.title,
            icon: "file-text",
            canDrag: writable,
            canDrop: writable,
            contextMenuActions: [renameNoteAction(note.id, writable)],
            resource: noteResource(note.id, note.title, ctx, writable),
            target: noteTarget(note.id, note.title, ctx, writable),
          });
          const folderIds = new Set(folders.map((folder) => folder.id));
          return [
            {
              id: "notes",
              collapsible: false,
              nodes: [
                {
                  id: "notes",
                  label: l10n("navigation.notes", "Notes"),
                  icon: "notebook-pen",
                  canDrop: writable,
                  collapsible: true,
                  canHide: true,
                  actions: [newNoteAction(writable), newFolderAction(writable)],
                  contextMenuActions: [newNamedNoteAction(writable)],
                  children: [
                    ...folders.map((folder) => ({
                      id: `folder:${folder.id}`,
                      label: folder.title,
                      icon: "folder",
                      canDrop: writable,
                      collapsible: true,
                      actions: [newNoteAction(writable, folder.id)],
                      contextMenuActions: [newNamedNoteAction(writable, folder.id), ...folderActions(folder, writable)],
                      children: notes.filter((note) => note.folderId === folder.id).map(noteNode),
                    })),
                    ...notes.filter((note) => !note.folderId || !folderIds.has(note.folderId)).map(noteNode),
                  ],
                },
              ],
            },
          ];
        }}
      />
    ),
  },
});

export const notesTreeNavigation = defineNavigationTree({
  id: "note-list",
  owner: workbenchModes.project,
  slot: "content",
  view: notesTree.ref,
  resourceScope: "project",
});
