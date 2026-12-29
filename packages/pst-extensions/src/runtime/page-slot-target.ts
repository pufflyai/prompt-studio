import type { NavigationTarget, NavigationTargetPage, NavigationTargetPanel, PageRef } from "@pstdio/sdk/extensions";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";

type Operation = NavigationTargetPage | NavigationTargetPanel;

const pageTarget = <Target extends Operation>(target: Target) => {
  if (target.kind !== "panel" || target.panel.kind !== "page-slot") return target;
  const { page, id } = target.panel;
  return { kind: "page" as const, page, tab: id, ...(target.resource ? { resource: target.resource } : {}) };
};

// Two extensions can each have a page with the same name. A page without an owner belongs to `ownerId`.
const samePage = (left: PageRef, right: PageRef, ownerId = "") =>
  left.id === right.id &&
  canonicalExtensionId(left.extensionId ?? ownerId) === canonicalExtensionId(right.extensionId ?? ownerId);

const mergeSections = (targets: readonly Operation[], ownerId?: string) => {
  const merged: Operation[] = [];
  for (const requested of targets) {
    const target = pageTarget(requested);
    const opened = merged.findIndex(
      (other) => other.kind === "page" && target.kind === "page" && samePage(other.page, target.page, ownerId),
    );
    const page = merged[opened];
    if (target === requested || page?.kind !== "page" || target.kind !== "page") merged.push(target);
    else merged[opened] = { ...page, tab: target.tab, resource: page.resource ?? target.resource };
  }
  return merged;
};

/** Installed extensions can still name a tab of a page. It is now a section of the page's view. */
export const toPageSectionTarget = (target: NavigationTarget, ownerId?: string): NavigationTarget => {
  if (target.kind === "compound") return { ...target, targets: mergeSections(target.targets, ownerId) };
  return target.kind === "panel" ? pageTarget(target) : target;
};
