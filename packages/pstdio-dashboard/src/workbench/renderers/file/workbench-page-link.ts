import { defaultPageResourceCodec, parseWorkbenchPageUrl } from "pstdio-api-contracts";
import type { WorkbenchCore } from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";

type PageLinkWorkbench = Pick<WorkbenchCore, "pages" | "navigation" | "notifications" | "resources">;

const unavailable = "This page or document is unavailable in this project.";
const foreign = "This link belongs to another project.";

// Reads the link as a page location in the current project, or explains why it cannot open.
const pageLinkTarget = (workbench: PageLinkWorkbench, url: URL) => {
  const projectId = workbench.pages.store.getState().projectId;
  if (!projectId || decodeURIComponent(url.pathname.split("/")[2] ?? "") !== projectId) throw new Error(foreign);
  const pages = workbench.pages.listPages();
  const destination = parseWorkbenchPageUrl({
    url: url.pathname + url.search,
    projectId,
    pages,
    resources: defaultPageResourceCodec,
  });
  const page = destination && pages.find((item) => item.id === destination.pageId);
  if (!destination || !page) throw new Error(unavailable);
  if (destination.resource?.projectId && destination.resource.projectId !== projectId) throw new Error(foreign);
  return {
    kind: "page" as const,
    page: page.ref,
    resource: destination.resource,
    section: destination.section,
    position: destination.position,
    params: destination.params,
  };
};

/**
 * Opens a same-origin `/projects/...` link with workbench navigation, so Back returns to the document.
 * Returns false for other links, which keep their browser behavior.
 */
export const openWorkbenchPageLink = (
  workbench: PageLinkWorkbench,
  href: string,
  origin = globalThis.location?.origin,
) => {
  // A root-relative path stays in this app, even in a document with an opaque origin.
  const relative = /^\/(?!\/)/.test(href);
  let url: URL;
  try {
    url = new URL(href, relative ? "http://workbench.local" : undefined);
  } catch {
    return false;
  }
  if ((!relative && url.origin !== origin) || !url.pathname.startsWith("/projects/")) return false;
  void runUserAction(workbench, "Open link", async () => {
    const target = pageLinkTarget(workbench, url);
    const { resource } = target;
    const lookup = resource && workbench.resources.getKind(resource.type, resource.extensionId)?.lookup;
    if (resource && lookup) {
      // A stale link must not let the owner fall back to another resource.
      const source = workbench.pages.store.getState().location;
      if (!(await lookup(resource, AbortSignal.timeout(10_000)))) throw new Error(unavailable);
      if (workbench.pages.store.getState().location !== source) return;
    }
    return workbench.navigation.openTarget(target);
  });
  return true;
};
