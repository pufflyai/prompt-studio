import { contributionRefId } from "@pstdio/sdk/extensions";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import type { NavigationTarget } from "pstdio-api-contracts/extension-kernel";

type Metadata = Pick<WorkbenchExtensionMetadata, "navigationItems" | "pages" | "views" | "placements">;

/** Only navigation destinations contribute speculative worker cost; no hidden iframe is created. */
export const navigationWebviewOwners = (metadata: Metadata) => {
  const owners = new Set<string>();
  const pages = new Set<string>();
  const visitView = (id: string) => {
    const view = metadata.views.find((candidate) => candidate.id === id);
    if (view?.body.kind === "webview") owners.add(view.extensionId);
  };
  const visitItem = (item: Metadata["placements"][number]["item"]) =>
    visitView(contributionRefId(item.kind === "view" ? item.view : item.binding.view));
  const visitPlacement = (id: string) => {
    const placement = metadata.placements.find((candidate) => candidate.id === id);
    if (placement) visitItem(placement.item);
  };
  const visitPlaceholder = (
    empty: Extract<Metadata["pages"][number]["main"], { kind: "view" | "panels" }>["empty"],
  ) => {
    if (empty) visitView(contributionRefId("view" in empty ? empty.view : empty));
  };
  const visitPage = (id: string) => {
    if (pages.has(id)) return;
    pages.add(id);
    const page = metadata.pages.find((candidate) => candidate.id === id);
    if (!page) return;
    const main = page.main;
    switch (main.kind) {
      case "group":
        visitPage(contributionRefId(main.default));
        break;
      case "view":
        visitView(contributionRefId(main.view));
        visitPlaceholder(main.empty);
        break;
      case "panels":
        visitPlaceholder(main.empty);
        if (typeof main.landing === "object") visitPlacement(contributionRefId(main.landing));
        break;
    }
    if (page.panelView) visitPlacement(contributionRefId(page.panelView));
    for (const slot of page.slots) visitItem(slot.item);
  };
  const visit = (target: NavigationTarget) => {
    if (target.kind === "compound") {
      for (const item of target.targets) visit(item);
    } else if (target.kind === "panel") {
      const panel = target.panel;
      if (panel.kind === "placement") visitPlacement(contributionRefId(panel));
      else {
        const page = metadata.pages.find((candidate) => candidate.id === contributionRefId(panel.page));
        const slot = page?.slots.find((candidate) => candidate.id === panel.id);
        if (slot) visitItem(slot.item);
      }
    } else if (target.kind === "page" || target.kind === "dialog") visitPage(contributionRefId(target.page));
    else if (target.kind === "viewer" && target.page) visitPage(contributionRefId(target.page));
  };
  for (const item of metadata.navigationItems) visit(item.action);
  return owners;
};
