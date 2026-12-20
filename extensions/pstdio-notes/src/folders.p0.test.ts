import { expect, test } from "bun:test";
import { createFolder, deleteFolder, listFolders, moveNote, renameFolder } from "./folders";
import { noteStorage } from "./note-storage.fixture";
import { createNote, listNotes, readNote, writeNote } from "./notes";
import { createNotesMount } from "./test-mount";

test("moves notes into a folder without changing their identity or content", async () => {
  const mount = createNotesMount();
  const folder = await createFolder(mount, noteStorage().records.ids.create(), "Research");
  const note = await createNote(mount, noteStorage().records.ids.create(), "Reading list");
  await writeNote(mount, note.id, "Keep this content");
  await moveNote(mount, note.id, folder.id);
  expect(await listFolders(mount)).toEqual([folder]);
  expect(await listNotes(mount)).toMatchObject([{ id: note.id, title: note.title, folderId: folder.id }]);
  expect(await readNote(mount, note.id)).toBe("Keep this content");
  await moveNote(mount, note.id);
  expect((await listNotes(mount))[0].folderId).toBeUndefined();
});

test("renames folders and preserves their notes when a folder is removed", async () => {
  const mount = createNotesMount();
  const folder = await createFolder(mount, noteStorage().records.ids.create(), "Ideas");
  const note = await createNote(mount, noteStorage().records.ids.create());
  await moveNote(mount, note.id, folder.id);
  await renameFolder(mount, folder.id, "Collected ideas");
  expect(await listFolders(mount)).toEqual([{ id: folder.id, title: "Collected ideas" }]);
  await deleteFolder(mount, folder.id);
  expect(await listFolders(mount)).toEqual([]);
  expect(await listNotes(mount)).toMatchObject([{ id: note.id, title: "New note" }]);
  expect((await listNotes(mount))[0].folderId).toBeUndefined();
});

test("folder deletion sees a note assigned after listing its files", async () => {
  const mount = createNotesMount();
  const folder = await createFolder(mount, "ideas", "Ideas");
  const note = await createNote(mount, "note", "Draft");
  const readText = mount.readText;
  mount.readText = async (path) => {
    if (path === `${note.id}/content.md`) await moveNote(mount, note.id, folder.id);
    return readText(path);
  };
  await deleteFolder(mount, folder.id);
  expect(await mount.exists(`${note.id}/folder.txt`)).toBe(false);
  expect(await mount.exists(`${note.id}/content.md`)).toBe(true);
});

test("rejects missing folders and blank folder names without moving a note", async () => {
  const mount = createNotesMount();
  const note = await createNote(mount, noteStorage().records.ids.create());
  await expect(createFolder(mount, noteStorage().records.ids.create(), " \n ")).rejects.toThrow("name");
  await expect(moveNote(mount, note.id, "missing")).rejects.toThrow("Folder not found");
  expect((await listNotes(mount))[0].folderId).toBeUndefined();
});

test("rejects duplicate folder names on creation and rename, ignoring case and surrounding space", async () => {
  const mount = createNotesMount();
  const first = await createFolder(mount, noteStorage().records.ids.create(), "Research");
  await expect(createFolder(mount, noteStorage().records.ids.create(), " research ")).rejects.toThrow("already exists");
  const second = await createFolder(mount, noteStorage().records.ids.create(), "Ideas");
  await expect(renameFolder(mount, second.id, "RESEARCH")).rejects.toThrow("already exists");
  await renameFolder(mount, first.id, "RESEARCH");
  expect(await listFolders(mount)).toEqual([
    { id: second.id, title: "Ideas" },
    { id: first.id, title: "RESEARCH" },
  ]);
});
