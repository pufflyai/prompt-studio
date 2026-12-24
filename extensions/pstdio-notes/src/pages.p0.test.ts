import { describe, expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { parseNoteDocument } from "./note-frontmatter";
import { noteStorage } from "./note-storage.fixture";
import { createNote, deleteNote, listNotes, renameNote } from "./notes";
import { editor, notePage, noteResource } from "./pages";
import { createNotesMount } from "./test-mount";
import { noteText } from "./text-source";

const createContext = (files = "write") => {
  const mount = createNotesMount();
  return {
    mount,
    ctx: {
      artifacts: { mount: () => mount },
      events: { emit: async () => undefined },
      workspaces: {
        getDefault: async () => ({
          execution_kind: "local",
          provider_state: "ready",
          root_path: "/notes",
          provider_capabilities_json: { files },
        }),
      },
    },
  };
};

const load = async (ctx: unknown, id?: string) => {
  const result = await editor.body.load(
    ctx as never,
    { renderer: { rendererId: "notes", ...(id ? { resource: { type: "note", id } } : {}) } } as never,
  );
  return "content" in result ? { ...result, content: parseNoteDocument(result.content ?? "").body } : result;
};

const save = async (ctx: unknown, id: string, content: string) => {
  const params = { noteId: id };
  const source = await noteText.resolve(ctx as never, { params });
  const body = parseNoteDocument(source.content).body;
  const prefix = source.content.slice(0, source.content.length - body.length);
  return noteText.project(ctx as never, { params, content: `${prefix}\n\n${content}` });
};

describe("note editor", () => {
  test("resolving write access keeps the restored note on the same document", () => {
    const resource = noteResource("saved", "Saved", undefined, true);
    const restored = noteResource("saved", "Saved");
    const { metadataKey } = editor.body.document;
    const key = (note: ResourceRef) => [note.id, note.metadata?.[metadataKey]];
    expect(key(resource)).toEqual(key(restored));
    expect(key(resource)).toEqual(key(noteResource("saved", "Renamed", undefined, false)));
    expect(key(resource)).not.toEqual(key(noteResource("other", "Saved")));
  });

  test("loads read-only note content without allowing edits", async () => {
    const { ctx, mount } = createContext("read");
    const note = await createNote(mount, noteStorage().records.ids.create(), "Read-only note");
    expect(await load(ctx, note.id)).toMatchObject({ content: "", editable: false });
  });

  test("does not read unavailable note files", async () => {
    const { ctx } = createContext("none");
    ctx.artifacts.mount = () => {
      throw new Error("Files unavailable");
    };
    expect(await load(ctx, "note-1")).toMatchObject({ emptyState: expect.any(Object) });
  });
  test("opens a new note with an empty body", async () => {
    const { ctx, mount } = createContext();
    const note = await createNote(mount, noteStorage().records.ids.create(), "Release checklist");
    mount.exists = () => {
      throw new Error("A successful read does not need a separate existence check");
    };
    expect(await load(ctx, note.id)).toMatchObject({ mimeType: "text/markdown", content: "" });
    expect(
      await notePage.main.tab.query(ctx as never, { renderer: { resource: { type: "note", id: note.id } } }),
    ).toEqual({ label: "Release checklist" });
  });

  test("asks for a note when the page has none open", async () => {
    const { ctx } = createContext();
    expect(await load(ctx)).toMatchObject({ emptyState: { title: "No note open" } });
  });

  test("keeps Markdown source intact across saves and reloads without changing the title", async () => {
    const { ctx, mount } = createContext();
    const note = await createNote(mount, noteStorage().records.ids.create(), "My title");
    const content = "# A different heading\n\n- [ ] Try **bold** and `code`\n";
    await save(ctx, note.id, content);
    expect(await load(ctx, note.id)).toMatchObject({ content });
    expect(await listNotes(mount)).toMatchObject([{ id: note.id, title: "My title" }]);
  });

  test("loads the current title for an open tab after a rename", async () => {
    const { ctx, mount } = createContext();
    const note = await createNote(mount, noteStorage().records.ids.create(), "Original");
    await renameNote(mount, note.id, "Renamed");
    const query = notePage.main.tab.query;
    expect(
      await query(ctx as never, {
        renderer: { resource: { type: "note", id: note.id, label: "Original" } },
      }),
    ).toMatchObject({
      label: "Renamed",
    });
  });

  test("handles a note removed while the editor is opening", async () => {
    const { ctx, mount } = createContext();
    const note = await createNote(mount, noteStorage().records.ids.create(), "Removing");
    const readText = mount.readText;
    mount.readText = async (path) => {
      await deleteNote(mount, note.id);
      return readText(path);
    };
    expect(await load(ctx, note.id)).toMatchObject({ emptyState: { title: "Note not found" } });
  });

  test("does not bring back a note that was deleted while its tab stayed open", async () => {
    const { ctx, mount } = createContext();
    const note = await createNote(mount, noteStorage().records.ids.create(), "Dropped");
    await deleteNote(mount, note.id);
    await expect(save(ctx, note.id, "# Dropped\n\nrestored?\n")).rejects.toThrow();
    expect(await listNotes(mount)).toEqual([]);
    expect(await load(ctx, note.id)).toMatchObject({ emptyState: { title: "Note not found" } });
  });
});
