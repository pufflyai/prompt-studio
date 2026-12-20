import type { WorkspaceCapabilities } from "./extension-kernel/types/extension";

export type { WorkspaceCapabilities } from "./extension-kernel/types/extension";

export const defaultLocalWorkspaceCapabilities: WorkspaceCapabilities = {
  files: "write",
  diff: true,
  merge: true,
  rebase: true,
  delete: true,
};

export const folderWorkspaceCapabilities: WorkspaceCapabilities = {
  files: "write",
  diff: false,
  merge: false,
  rebase: false,
  delete: false,
};
