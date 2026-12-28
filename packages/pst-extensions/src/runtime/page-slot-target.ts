import type { NavigationTarget, NavigationTargetPage, NavigationTargetPanel } from "@pstdio/sdk/extensions";

type Operation = NavigationTargetPage | NavigationTargetPanel;

const pageTarget = <Target extends Operation>(target: Target) => {
  if (target.kind !== "panel" || target.panel.kind !== "page-slot") return target;
  const { page, id } = target.panel;
  return { kind: "page" as const, page, tab: id, ...(target.resource ? { resource: target.resource } : {}) };
};

const mergeSections = (targets: readonly Operation[]) => {
  const merged: Operation[] = [];
  for (const requested of targets) {
    const target = pageTarget(requested);
    const opened = merged.findIndex(
      (other) => other.kind === "page" && target.kind === "page" && other.page.id === target.page.id,
    );
    const page = merged[opened];
    if (target === requested || page?.kind !== "page" || target.kind !== "page") merged.push(target);
    else merged[opened] = { ...page, tab: target.tab, resource: page.resource ?? target.resource };
  }
  return merged;
};

/** Installed extensions can still name a tab of a page. It is now a section of the page's view. */
export const toPageSectionTarget = (target: NavigationTarget): NavigationTarget => {
  if (target.kind === "compound") return { ...target, targets: mergeSections(target.targets) };
  return target.kind === "panel" ? pageTarget(target) : target;
};
