import { defaultPageResourceCodec, parseWorkbenchPageUrl } from "pstdio-api-contracts";
import type { WorkbenchCore } from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";

/**
 * Opens a same-origin `/projects/...` link with workbench navigation, so Back returns to the document.
 * Returns false for other links, which keep their browser behavior.
 */
export const openWorkbenchPageLink = (
  workbench: Pick<WorkbenchCore, "pages" | "navigation" | "notifications">,
  href: string,
  origin = globalThis.location.origin,
) => {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/projects/")) return false;
  void runUserAction(workbench, "Open link", () => {
    const projectId = workbench.pages.store.getState().projectId;
    if (!projectId || decodeURIComponent(url.pathname.split("/")[2] ?? "") !== projectId)
      throw new Error("This link belongs to another project.");
    const pages = workbench.pages.listPages();
    const destination = parseWorkbenchPageUrl({
      url: url.pathname + url.search,
      projectId,
      pages,
      resources: defaultPageResourceCodec,
    });
    const page = destination && pages.find((item) => item.id === destination.pageId);
    if (!destination || !page) throw new Error("This page or document is unavailable in this project.");
    if (destination.resource?.projectId && destination.resource.projectId !== projectId)
      throw new Error("This link belongs to another project.");
    return workbench.navigation.openTarget({
      kind: "page",
      page: page.ref,
      resource: destination.resource,
      section: destination.section,
      position: destination.position,
      params: destination.params,
    });
  });
  return true;
};
