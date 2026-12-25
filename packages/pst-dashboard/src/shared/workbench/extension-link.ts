import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import {
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import type { WorkbenchCore } from "@/workbench/public/index";

interface ExtensionLink {
  projectId: string;
  /** Omitted by a link to the whole Extensions list. */
  extensionId?: string;
}

/** The address of one extension. Extensions is a dialog, so this opens over the project's page. */
export const extensionLinkPath = (projectId: string, extensionId: string) =>
  `/projects/${encodeURIComponent(projectId)}/extensions/${encodeURIComponent(extensionId)}`;

/** Longer paths, such as `/projects/<id>/extensions/<extension>/<page>`, belong to an extension's own pages. */
export const readExtensionLink = (url: string): ExtensionLink | undefined => {
  const segments = new URL(url, "http://dashboard.local").pathname.split("/").filter(Boolean);
  const [scope, projectId, section, extensionId] = segments;
  if (scope !== "projects" || !projectId || section !== "extensions" || segments.length > 4) return undefined;
  try {
    return {
      projectId: decodeURIComponent(projectId),
      ...(extensionId ? { extensionId: decodeURIComponent(extensionId) } : {}),
    };
  } catch {
    return undefined;
  }
};

/** Open a link that started the dashboard, once its project has restored the page underneath. */
export const openInitialExtensionLink = (workbench: WorkbenchCore, link: ExtensionLink) => {
  let unsubscribe: (() => void) | undefined;
  const open = () => {
    if (getDashboardExtensionsRegisteredProjectId(workbench) !== link.projectId) return false;
    unsubscribe?.();
    // Let project bootstrap finish restoring its initial page first.
    queueMicrotask(() => {
      if (getDashboardSelectedProjectId(workbench) !== link.projectId) return;
      void workbench.commands.executeCommand(dashboardCommandIds.openExtensions, link);
    });
    return true;
  };
  if (!open()) unsubscribe = subscribeDashboardExtensionsRegisteredProject(workbench, open);
};
