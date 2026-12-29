import {
  type DataTableRendererRowActivationHandler,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { File, Table } from "@pstdio/sdk/extensions/components";

const note = defineResourceKind({ id: "note", label: "Note" });

// An explicit callback type breaks the inference cycle when a table opens a page that is defined later.
const activate: DataTableRendererRowActivationHandler = (ctx, { row }) =>
  ctx.navigation.open({ kind: "page", page: notePage.ref, resource: row.resource });

const table = defineView({
  id: "notes-table",
  title: l10n("notes.title", "Notes"),
  body: {
    kind: "composed",
    render: () => (
      <Table columns={[{ id: "title", label: "Title" }]} query={() => ({ rows: [] })} onRowActivate={activate} />
    ),
  },
});
const editor = defineView({
  id: "note",
  title: l10n("note.title", "Note"),
  body: {
    kind: "composed",
    render: () => <File load={(_ctx, { renderer }) => ({ fileName: "note.md", content: renderer.resource!.id })} />,
  },
});
const notesPage = definePage({
  id: "notes",
  title: l10n("notes.title", "Notes"),
  path: "notes",
  mode: workbenchModes.project,
  view: table.ref,
});
const notePage = definePage({
  id: "note",
  title: l10n("note.title", "Note"),
  path: "note",
  mode: workbenchModes.project,
  parent: notesPage.ref,
  resource: { kinds: [note.ref] },
  view: editor.ref,
});

export { editor, notePage, notesPage, table };
