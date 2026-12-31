import type { ResourceRef } from "@pstdio/sdk/extensions";
import type { Rule } from "./model";
import { type Chapter, ruleLabel } from "./model";
import type { BookResourceType } from "./resource-catalog";

export const bookTarget = {
  kind: "page" as const,
  page: { kind: "page" as const, id: "book", extensionId: "pstdio.decision-book" },
};
export const resourceTarget = (type: BookResourceType, id: string, label: string, projectId: string) => ({
  kind: "page" as const,
  page: { kind: "page" as const, id: type, extensionId: "pstdio.decision-book" },
  resource: { type, id, label, extensionId: "pstdio.decision-book", projectId },
  parent: bookTarget,
});
// These open beside the list, so a reader keeps their place in it.
export const opensInPanel = (type: BookResourceType) => ["idea", "decision", "guideline"].includes(type);
export const decisionPanel = { kind: "placement", id: "decision", extensionId: bookTarget.page.extensionId } as const;
export function openTarget(
  type: BookResourceType,
  id: string,
  label: string,
  projectId: string,
  retain = false,
) {
  const open = retain && type !== "idea" ? ("pin" as const) : ("preview" as const);
  const target = resourceTarget(type, id, label, projectId);
  return opensInPanel(type)
    ? { kind: "panel" as const, panel: decisionPanel, open, resource: target.resource }
    : target;
}
export const ruleTarget = (id: string, label: string, projectId: string, chapter: Chapter, displayId = id) => ({
  ...resourceTarget("rule", id, `${displayId} ${label}`, projectId),
  parent: resourceTarget("chapter", String(chapter.id), chapter.title, projectId),
});

export const ruleSelectionTarget = (
  rule: Rule,
  chapter: Chapter,
  projectId: string,
  current?: Rule,
  source?: ResourceRef,
) => {
  const target = ruleTarget(rule.ref, rule.title, projectId, chapter, ruleLabel(rule));
  if (source?.type === "rule" && current?.chapter === rule.chapter)
    return {
      kind: "viewer" as const,
      operation: "replace" as const,
      from: source,
      resource: target.resource,
      page: target.page,
    };
  return target;
};
