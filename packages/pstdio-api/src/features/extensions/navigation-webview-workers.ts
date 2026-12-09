import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import type { NavigationTarget } from "pstdio-api-contracts/extension-kernel";

const referenceId = (ref: { id: string; extensionId?: string; kind: string }) =>
  ref.extensionId && ref.extensionId !== "pstdio" ? `${ref.extensionId}.${ref.kind}.${ref.id}` : ref.id;

/** Only navigation destinations contribute speculative worker cost; no hidden iframe is created. */
export const navigationWebviewOwners = (metadata: WorkbenchExtensionMetadata) => {
  const owners = new Set<string>();
  const visitView = (id: string) => {
    const view = metadata.views.find((candidate) => candidate.id === id);
    if (view?.body.kind === "webview") owners.add(view.extensionId);
  };
  const visit = (target: NavigationTarget) => {
    if (target.kind === "compound") {
      for (const item of target.targets) visit(item);
      return;
    }
    if (target.kind === "panel") {
      visitView(referenceId(target.panel));
      return;
    }
    if (target.kind !== "page") return;
    const page = metadata.pages.find((candidate) => candidate.id === referenceId(target.page));
    if (page?.main.kind === "view") visitView(referenceId(page.main.view));
  };
  for (const item of metadata.navigationItems) visit(item.action);
  return owners;
};
