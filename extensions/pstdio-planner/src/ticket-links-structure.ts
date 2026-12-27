import { l10n, type TreeViewSectionStructure } from "@pstdio/sdk/extensions";

export const ticketLinksStructure: TreeViewSectionStructure[] = [
  { id: "files", label: l10n("navigation.files", "Files") },
  { id: "workspaces", label: l10n("navigation.workspaces", "Workspaces") },
  { id: "sessions", label: l10n("navigation.sessions", "Sessions") },
];
