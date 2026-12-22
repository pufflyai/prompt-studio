import { quoteYamlScalar } from "@pstdio/sdk/data";
import type { ArtifactMount } from "@pstdio/sdk/extensions";
import { buildNoteDocument, firstNoteTitle, parseNoteDocument } from "./note-frontmatter";
import { writeResourceInOrder } from "./resource-writes";

export type NotesMount = Pick<ArtifactMount, "exists" | "list" | "readText" | "writeText" | "updateText" | "delete">;
export type NotesFileList = Awaited<ReturnType<NotesMount["list"]>>;

const CONTENT_PATH = "/content.md";
export const notePath = (id: string) => `${id}${CONTENT_PATH}`;
const titlePath = (id: string) => `${id}/title.txt`;
export const noteOrderPath = ".order.json";
export const noteFolderPath = (id: string) => `${id}/folder.txt`;

const readSidecar = async (mount: NotesMount, path: string, paths?: ReadonlySet<string>) => {
  if (!(paths ? paths.has(path) : await mount.exists(path))) return undefined;
  try {
    return await mount.readText(path);
  } catch (error) {
    if (await mount.exists(path)) throw error;
    return undefined;
  }
};

const noteTitle = (rawTitle: string) => {
  const title = rawTitle.trim();
  if (!title) throw new Error("A note title is required.");
  return title;
};

export const noteExists = (mount: NotesMount, id: string) => mount.exists(notePath(id));
const readNoteDocument = async (mount: NotesMount, id: string, paths?: ReadonlySet<string>) => {
  const document = parseNoteDocument(await mount.readText(notePath(id)));
  // Existing sidecar titles move into front matter on the next save or rename.
  if (document.title === undefined) document.title = await readSidecar(mount, titlePath(id), paths);
  return document;
};
export const readNote = async (mount: NotesMount, id: string) => (await readNoteDocument(mount, id)).body;
export const readNoteSource = (mount: NotesMount, id: string) => mount.readText(notePath(id));
export const readNoteTitle = async (mount: NotesMount, id: string, paths?: ReadonlySet<string>) =>
  (await readNoteDocument(mount, id, paths)).title || "New note";

export const readExistingNoteTitle = async (mount: NotesMount, id: string) => {
  try {
    return await readNoteTitle(mount, id);
  } catch (error) {
    if (await noteExists(mount, id)) throw error;
    return undefined;
  }
};

const saveNoteDocument = async (mount: NotesMount, id: string, body: string, title: string, fields: string) => {
  await mount.updateText(notePath(id), buildNoteDocument(body, title, fields));
  if (await mount.exists(titlePath(id))) await mount.delete(titlePath(id));
};

export const writeNote = (mount: NotesMount, id: string, content: string) =>
  writeResourceInOrder(id, async () => {
    const document = await readNoteDocument(mount, id);
    const title = document.title || firstNoteTitle(content);
    await saveNoteDocument(mount, id, content, title, document.fields);
  });

/** Shared editors own the complete source; ordinary body edits must keep its header bytes. */
export const writeNoteSource = (mount: NotesMount, id: string, content: string) =>
  writeResourceInOrder(id, async () => {
    const stored = await readNoteSource(mount, id);
    const current = parseNoteDocument(stored);
    if (current.title === undefined) current.title = await readSidecar(mount, titlePath(id));
    const document = parseNoteDocument(content);
    let next = content;
    if (!document.title) {
      const title = current.title || firstNoteTitle(document.body);
      if (document.title === undefined) next = buildNoteDocument(document.body, title, document.fields);
      else if (title) next = content.replace(/^title:[^\r\n]*/m, () => `title: ${quoteYamlScalar(title)}`);
    }
    if (next !== stored) await mount.updateText(notePath(id), next);
    const sidecar = await mount.exists(titlePath(id));
    if (sidecar) await mount.delete(titlePath(id));
    return next !== stored || sidecar;
  });
export const deleteNote = (mount: NotesMount, id: string) => writeResourceInOrder(id, () => mount.delete(id));

export const renameNote = async (mount: NotesMount, id: string, rawTitle: string) =>
  writeResourceInOrder(id, async () => {
    const title = noteTitle(rawTitle);
    const document = await readNoteDocument(mount, id);
    await saveNoteDocument(mount, id, document.body, title, document.fields);
    return { id, title };
  });

export const hasSavedNoteTitle = (mount: NotesMount, id: string, title: string) =>
  writeResourceInOrder(id, async () => {
    if (!(await noteExists(mount, id)) || (await mount.exists(titlePath(id)))) return false;
    return parseNoteDocument(await mount.readText(notePath(id))).title === title;
  });

export const listNotes = async (mount: NotesMount, files?: NotesFileList) => {
  const paths = files && new Set(files.map(({ path }) => path));
  const noteFiles = files
    ? files.filter(({ path }) => path.endsWith(CONTENT_PATH) && path.indexOf("/") === path.length - CONTENT_PATH.length)
    : await mount.list(`*${CONTENT_PATH}`);
  const notes = [];
  // Queue one row at a time so opening an editor can interleave its file reads.
  for (const file of noteFiles) {
    const id = file.path.slice(0, -CONTENT_PATH.length);
    try {
      const document = await readNoteDocument(mount, id, paths);
      notes.push({
        id,
        title: document.title || "New note",
        body: document.body,
        folderId: (await readSidecar(mount, noteFolderPath(id), paths)) || undefined,
        updatedAt: file.updatedAt ?? "",
      });
    } catch (error) {
      if (await noteExists(mount, id)) throw error;
    }
  }
  const sorted = notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
  const savedOrder = await readSidecar(mount, noteOrderPath, paths);
  if (savedOrder === undefined) return sorted;
  const order: string[] = JSON.parse(savedOrder);
  const positions = new Map(order.map((id, index) => [id, index]));
  return sorted.sort((a, b) => (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length));
};

export const createNote = async (mount: NotesMount, id: string, rawTitle?: string) => {
  // An empty title permits exactly one automatic rename on the first nonempty save.
  const title = rawTitle === undefined ? "" : noteTitle(rawTitle);
  await mount.writeText(notePath(id), buildNoteDocument("", title));
  return { id, title: title || "New note" };
};
