import { defineCommandPaletteResource, l10n, viewDataEvents } from "@pstdio/sdk/extensions";
import { notesFileAccess } from "./file-access";
import { listNotes } from "./notes";
import { note, notesChanged, notesMount, noteTarget } from "./pages";

export const noteResources = defineCommandPaletteResource({
  id: "notes",
  title: l10n("search.notes", "Notes"),
  resourceKind: note.ref,
  refreshEvents: [notesChanged, viewDataEvents.workspacesChanged],
  query: async (ctx, input) => {
    const { readable, writable } = await notesFileAccess(ctx);
    if (!readable) return { items: [] };
    const mount = notesMount(ctx);
    // Each mount call is a storage round trip. One listing answers which sidecars exist.
    const notes = await listNotes(mount, await mount.list());
    const query = input.query.trim().toLowerCase();
    return {
      items: notes
        .filter((note) => !query || `${note.title}\n${note.body}`.toLowerCase().includes(query))
        .slice(0, input.limit)
        .map((note) => ({
          id: note.id,
          label: note.title,
          icon: "file-text",
          target: noteTarget(note.id, note.title, ctx, writable),
        })),
    };
  },
});
