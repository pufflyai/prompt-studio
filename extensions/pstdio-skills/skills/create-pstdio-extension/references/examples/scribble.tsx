import {
  defineArtifactMount,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { File, Table } from "@pstdio/sdk/extensions/components";

const note = defineResourceKind({ id: "scribble-note", label: "Note" });
const pageRef = { kind: "page" as const, id: "scribble-note" };
// Note bodies are files. Records are for small structured data, and the host refuses records over 256 KiB.
const noteFiles = defineArtifactMount({ id: "notes", path: "notes", label: "Notes" });
const documents = [
  { id: "welcome", label: "Welcome note", content: "# Welcome\n\nWrite something here.\n" },
  { id: "ideas", label: "Ideas note", content: "# Ideas\n\nKeep your ideas here.\n" },
];
const notes = defineView({
  id: "scribble-notes",
  title: l10n("scribble.title", "Scribble"),
  body: {
    kind: "composed",
    render: () => (
      <Table
        columns={[{ id: "title", label: "Title" }]}
        query={async () => ({
          rows: documents.map(({ id, label }) => ({
            id,
            values: { title: label },
            resource: { type: note.id, id, label },
          })),
        })}
        onRowActivate={(ctx, { row }) => {
          ctx.navigation.open({ kind: "page", page: pageRef, resource: row.resource });
        }}
      />
    ),
  },
});
const editor = defineView({
  id: "scribble-editor",
  title: "Note",
  body: {
    kind: "composed",
    render: () => (
      <File
        load={async (ctx, { renderer }) => {
          const fileName = `${renderer.resource!.id}.md`;
          const files = ctx.artifacts.mount(noteFiles.id);
          const initial = documents.find((document) => document.id === renderer.resource!.id)?.content ?? "";
          return { fileName, content: (await files.exists(fileName)) ? await files.readText(fileName) : initial };
        }}
        save={async (ctx, { renderer, content }) => {
          await ctx.artifacts.mount(noteFiles.id).writeText(`${renderer.resource!.id}.md`, content);
        }}
      />
    ),
  },
});
export const scribblePage = definePage({
  id: "scribble",
  title: l10n("scribble.title", "Scribble"),
  path: "scribble",
  mode: workbenchModes.project,
  view: notes.ref,
});
const notePage = definePage({
  id: pageRef.id,
  title: "Note",
  path: "scribble/note",
  mode: workbenchModes.project,
  parent: scribblePage.ref,
  resource: { kinds: [note.ref] },
  view: editor.ref,
});
export default defineExtension({
  artifactMounts: [noteFiles],
  resourceKinds: [note],
  views: [notes, editor],
  pages: [scribblePage, notePage],
  navigationItems: [
    defineNavigationItem({
      id: "scribble",
      label: "Scribble",
      icon: "Notebook",
      owner: workbenchModes.project,
      slot: "content",
      action: { kind: "page", page: scribblePage.ref },
    }),
  ],
});
