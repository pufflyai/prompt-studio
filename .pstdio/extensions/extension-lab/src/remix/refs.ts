import type { ExtensionContextBase, NavigationTarget, ResourceRef } from "@pstdio/sdk/extensions";

export const remixPages = {
  overview: { kind: "page", id: "remix" },
  board: { kind: "page", id: "remix-board" },
  plan: { kind: "page", id: "remix-plan" },
  brief: { kind: "page", id: "remix-brief" },
  issue: { kind: "page", id: "remix-issue" },
} as const;

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;
/** Cards, table rows, the timeline, links in text and the feed all open an issue with this target. */
export const openIssue = (resource: ResourceRef) =>
  ({ kind: "page", page: remixPages.issue, resource }) satisfies NavigationTarget;
export const issueRef = (id: string, scope: Scope) => ({
  type: "zipline.issue",
  id,
  extensionId: scope.extensionId,
  projectId: scope.projectId,
});
