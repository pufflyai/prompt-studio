import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { BOOK_PATH, type Book, parseBook, serializeBook } from "./model";
import { digest } from "./records";

export const resolveWorkspace = async (ctx: ExtensionContextBase, id?: string, writable = false) => {
  const selected = id ?? (await ctx.settings.get("workspaceId"));
  const workspace = selected ? await ctx.workspaces.get(String(selected)) : await ctx.workspaces.getDefault();
  const root = workspace?.rootPath;
  const state = workspace?.providerState;
  const kind = workspace?.executionKind;
  const files = workspace?.capabilities?.files;
  if (!workspace || !root || state !== "ready" || kind !== "local" || files === "none" || !files)
    throw new Error("Choose a ready local workspace with file access.");
  if (writable && files !== "write") throw new Error("This workspace is read-only.");
  return { workspace, root };
};
export const safePath = (path: string) => {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((part) => part === ".." || part === ".git") ||
    /^[a-z]:/i.test(path)
  )
    throw new Error(`Choose a path inside the project: ${path}`);
  return path;
};
export const readProjectText = async (root: string, path: string) => {
  try {
    return await readFile(join(root, safePath(path)), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};
const digestOf = (content: string | null) => (content ? digest(content) : "missing");
// An open page calls this often, so it reads the file without parsing it.
export const bookDigest = async (root: string) => digestOf(await readProjectText(root, BOOK_PATH));
export const readRepository = async (ctx: ExtensionContextBase, workspaceId?: string) => {
  const { workspace, root } = await resolveWorkspace(ctx, workspaceId);
  const content = await readProjectText(root, BOOK_PATH);
  return {
    workspaceId: workspace.id,
    root,
    content,
    digest: digestOf(content),
    book: content ? parseBook(content) : null,
  };
};
export const writeRepository = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
  before: string | null,
  book: Book,
) => {
  const { root } = await resolveWorkspace(ctx, workspaceId, true);
  const path = join(root, BOOK_PATH);
  const draft = `${path}.${crypto.randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(draft, serializeBook(book));
    // Compare last, then swap the whole file so a reader never sees half a book.
    if ((await readProjectText(root, BOOK_PATH)) !== before)
      throw new Error("The book changed before application. Reload and reconcile.");
    await rename(draft, path);
  } finally {
    await rm(draft, { force: true });
  }
  return readRepository(ctx, workspaceId);
};
