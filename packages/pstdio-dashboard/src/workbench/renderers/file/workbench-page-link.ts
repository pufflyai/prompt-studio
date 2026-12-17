import { defaultPageResourceCodec, parseWorkbenchPageUrl } from "pstdio-api-contracts";
import type { WorkbenchCore } from "../../model";
import { withHistoricalPageRoutes } from "../../model/controllers/page-location/page-url-resolver";
import { canonicalResourceRef } from "../../model/shared/contributions/resource-identity";
import { runUserAction } from "../../model/shared/run-user-action";

type PageLinkWorkbench = Pick<WorkbenchCore, "pages" | "navigation" | "notifications" | "resources">;

const unavailable = "This page or document is unavailable in this project.";
const foreign = "This link belongs to another project.";
// Only the latest activation in a workbench may navigate once its lookup finishes.
const activations = new WeakMap<object, number>();

// Reads the link as a page location in the current project, or explains why it cannot open.
const pageLinkTarget = (workbench: PageLinkWorkbench, url: URL) => {
  const projectId = workbench.pages.store.getState().projectId;
  if (!projectId || decodeURIComponent(url.pathname.split("/")[2] ?? "") !== projectId) throw new Error(foreign);
  const pages = workbench.pages.listPages();
  const destination = parseWorkbenchPageUrl({
    url: url.pathname + url.search,
    projectId,
    pages: withHistoricalPageRoutes(pages),
    resources: defaultPageResourceCodec,
  });
  const page = destination && pages.find((item) => item.id === destination.pageId);
  if (!destination || !page) throw new Error(unavailable);
  const resource = destination.resource && canonicalResourceRef(destination.resource);
  if (resource?.projectId && resource.projectId !== projectId) throw new Error(foreign);
  return {
    kind: "page" as const,
    page: page.ref,
    resource,
    section: destination.section,
    position: destination.position,
    params: destination.params,
  };
};

// Root-relative paths stay in this app, even in a document with an opaque origin.
const appUrl = (href: string, origin: string | undefined) => {
  try {
    if (/^\/(?!\/)/.test(href)) return new URL(href, "http://workbench.local");
    const url = new URL(href, origin && origin !== "null" ? origin : undefined);
    return url.origin === origin ? url : undefined;
  } catch {
    return undefined;
  }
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
  const url = appUrl(href, origin);
  if (!url?.pathname.startsWith("/projects/")) return false;
  const activation = (activations.get(workbench) ?? 0) + 1;
  activations.set(workbench, activation);
  void runUserAction(workbench, "Open link", async () => {
    const target = pageLinkTarget(workbench, url);
    const { resource } = target;
    const lookup = resource && workbench.resources.getKind(resource.type, resource.extensionId)?.lookup;
    if (resource && lookup) {
      // A stale link must not let the owner fall back to another resource.
      const source = workbench.pages.store.getState().location;
      const current = await lookup(resource, AbortSignal.timeout(10_000));
      if (activations.get(workbench) !== activation || workbench.pages.store.getState().location !== source) return;
      if (!current) throw new Error(unavailable);
    }
    return workbench.navigation.openTarget(target);
  });
  return true;
};
