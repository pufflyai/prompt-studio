import type { CommandRef } from "./types/commands";
import type { PageRef, ViewRef } from "./types/contribution-identity";

const extensionId = "pstdio.workspaces";
const page = (id: string): PageRef => ({ kind: "page", extensionId, id });
const view = (id: string, owner = extensionId): ViewRef => ({ kind: "view", extensionId: owner, id });
const command = (id: string): CommandRef => ({ kind: "command", extensionId, id });
/** Public destinations owned by the bundled Workspaces provider. */
export const workspacePages = {
  /** @deprecated The page is gone. Run `workspaceCommands.create`, which opens a dialog. */
  create: page("create"),
  list: page("workspaces"),
  files: page("files"),
  workspace: page("workspace"),
  overview: page("overview"),
  history: page("history"),
  /** @deprecated The page is gone. Run `workspaceCommands.rename` or `workspaceCommands.deleteEntry`. */
  form: page("action"),
  device: page("device"),
};
export const workspaceViews = {
  list: view("workspaces"),
  file: view("file", "pstdio.files"),
  tree: view("file-tree", "pstdio.files"),
  changes: view("changes"),
  summary: view("summary"),
  history: view("history"),
};
export const workspaceCommands = {
  open: command("open"),
  openFiles: command("open-files"),
  create: command("show-create"),
  rename: command("show-rename"),
  delete: command("show-delete"),
  session: command("open-session"),
  device: command("device"),
  createFile: command("create-file"),
  createDirectory: command("create-directory"),
  renameEntry: command("rename-entry"),
  deleteEntry: command("show-delete-entry"),
};
