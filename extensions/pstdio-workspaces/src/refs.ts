import type { CommandRef, PageRef } from "@pstdio/sdk/extensions";

const extensionId = "pstdio.workspaces";
const page = (id: string): PageRef => ({ kind: "page", extensionId, id });
const command = (id: string): CommandRef => ({ kind: "command", extensionId, id });
export const workspacePages = {
  list: page("workspaces"),
  files: page("files"),
  folder: page("folder"),
  workspace: page("workspace"),
  overview: page("overview"),
  history: page("history"),
  device: page("device"),
};
export const workspaceCommands = {
  open: command("open"),
  create: command("show-create"),
  rename: command("show-rename"),
  delete: command("show-delete"),
  session: command("open-session"),
  device: command("device"),
};

export const workspaceFileDocument = { metadataKey: "workspaceFilePath" };
