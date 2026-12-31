import type { CommandRef, PageRef } from "@pstdio/sdk/extensions";

const extensionId = "pstdio.files";
const workspace = (id: string): PageRef => ({ kind: "page", extensionId: "pstdio.workspaces", id });
const command = (id: string): CommandRef => ({ kind: "command", extensionId, id });
export const workspacePages = {
  files: { kind: "page", extensionId, id: "files" } as const,
  folder: workspace("folder"),
  workspace: workspace("workspace"),
  history: workspace("history"),
  overview: workspace("overview"),
};
export const workspaceCommands = {
  createFile: command("create-file"),
  createDirectory: command("create-directory"),
  renameEntry: command("rename-entry"),
  deleteEntry: command("show-delete-entry"),
};

export const workspaceFileDocument = { metadataKey: "workspaceFilePath" };
