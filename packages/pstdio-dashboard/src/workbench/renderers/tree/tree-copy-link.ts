import { serializeWorkbenchPageUrl } from "pstdio-api-contracts";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { NavigationTarget, WorkbenchCore } from "../../model";
import { getPageLocationPreparation } from "../../model/controllers/page-location/page-location-preparation";
import { getWorkbenchPageRegistryInternals } from "../../model/registries/pages/page-registry-internals";

const resolveTreeLink = (workbench: WorkbenchCore, target: NavigationTarget | undefined) => {
  if (target?.kind !== "page" && target?.kind !== "href") return;
  const base = globalThis.document?.baseURI ?? globalThis.location?.href;

  try {
    if (target.kind === "href") {
      const url = new URL(target.href, base);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
    }

    const { projectId } = workbench.pages.store.getState();
    if (!projectId || !base) return;
    const { location } = getPageLocationPreparation(workbench.pageLocations).resolve(target);
    const path = serializeWorkbenchPageUrl({
      projectId,
      location,
      pages: workbench.pages.listPages(),
      resources: getWorkbenchPageRegistryInternals(workbench.pages).resources,
    });
    return new URL(path, base).href;
  } catch {
    // A row can outlive its destination while an extension or page is being removed.
    return undefined;
  }
};

export const createTreeCopyLinkAction = (workbench: WorkbenchCore, target: NavigationTarget | undefined) => {
  const copyText = resolveTreeLink(workbench, target);
  if (!copyText) return;
  return { id: "workbench.copy-navigation-link", label: workbenchText("copyLink"), icon: "link", copyText };
};
