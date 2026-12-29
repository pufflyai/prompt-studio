import { type ExtensionContextBase, type NavigationTarget, qualifyRef, type ResourceRef } from "@pstdio/sdk/extensions";
import type { ZiplineIssue } from "./apps/zipline-data";

export const issueKind = { kind: "resource-kind", id: "zipline.issue" } as const;
export const ziplinePages = {
  board: { kind: "page", id: "zipline" },
  backlog: { kind: "page", id: "zipline-backlog" },
  insights: { kind: "page", id: "zipline-insights" },
} as const;
export const ziplineIssuePanel = qualifyRef("pstdio.extension-lab", { kind: "placement", id: "zipline-issue" });

/** The status travels as metadata, so Actions can use `when` and `disabledWhen` without a query. */
export const issueResource = (
  issue: Pick<ZiplineIssue, "id" | "title" | "status">,
  scope: Pick<ExtensionContextBase, "extensionId" | "projectId">,
) => ({
  type: issueKind.id,
  id: issue.id,
  label: `${issue.id} ${issue.title}`,
  icon: "circle-dot",
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { done: issue.status === "Done" },
});

/** Opens an issue in Side, so the board, the list or the insights stay in view. */
export const showIssue = (resource: ResourceRef) =>
  ({ kind: "panel", panel: ziplineIssuePanel, resource }) satisfies NavigationTarget;
