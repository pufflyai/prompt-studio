import {
  type ExtensionContextBase,
  type NavigationTargetPanel,
  qualifyRef,
  type ResourceRef,
} from "@pstdio/sdk/extensions";
import type { ZiplineIssue } from "./apps/zipline-data";

export const issueKind = { kind: "resource-kind", id: "zipline.issue" } as const;
export const ziplinePages = {
  board: { kind: "page", id: "zipline" },
  backlog: { kind: "page", id: "zipline-backlog" },
  insights: { kind: "page", id: "zipline-insights" },
} as const;
export const ziplineIssueSlot = "issue";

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

/** Opens an issue in the Side Panel of a Zipline page, so the board or the list stays in view. */
export const openIssuePanel = (page: keyof typeof ziplinePages, resource: ResourceRef) =>
  ({
    kind: "panel",
    panel: qualifyRef("pstdio.extension-lab", {
      kind: "page-slot",
      page: ziplinePages[page],
      id: ziplineIssueSlot,
    }),
    resource,
  }) satisfies NavigationTargetPanel;
