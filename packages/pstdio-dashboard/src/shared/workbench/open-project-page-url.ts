import type { ResourceRef } from "@pstdio/sdk/extensions";
import {
  defaultPageResourceCodec,
  isPromptStudioHref,
  parseResourceLink,
  parseWorkbenchPageUrl,
  serializeWorkbenchPageUrl,
} from "pstdio-api-contracts";
import { getApiClient } from "@/lib/api";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { getProjectExtensionMetadata } from "@/shared/extensions/api";
import { canonicalDashboardResource } from "@/shared/extensions/resource-identity";
import type { WorkbenchCore } from "@/workbench/public/index";
import { openDashboardResource } from "./resource-openers";

const projectPages = async (workbench: WorkbenchCore, projectId: string) => {
  const [, metadata] = await Promise.all([
    getApiClient().projects.get(projectId),
    getProjectExtensionMetadata(projectId),
  ]);
  return [
    ...workbench.pages.listPages().filter((page) => page.ref.extensionId === "pstdio"),
    ...metadata.pages.map((page) => ({
      id: page.id,
      ref: { kind: "page" as const, extensionId: page.extensionId, id: page.localId },
      path: page.path,
      document: page.document,
    })),
  ];
};

// Project changes release retained views. A browser navigation lets URL bootstrap
// select the destination and lets Back restore the source project as one entry.
// A newer navigation in the source project wins over a pending link lookup.
const assignProjectUrl = (input: ProjectNavigationInput, href: string) => {
  if (getDashboardSelectedProjectId(input.workbench) !== input.sourceProjectId) return;
  if (input.isCurrent?.() === false) return;
  window.location.assign(href);
};

interface ProjectNavigationInput {
  workbench: WorkbenchCore;
  sourceProjectId: string;
  /** False once a newer navigation or a closed source view supersedes this link. */
  isCurrent?(): boolean;
}

// A resource in a page link must belong to the project the path names.
const projectDestination = (
  url: string,
  projectId: string,
  pages: Parameters<typeof parseWorkbenchPageUrl>[0]["pages"],
) => {
  const destination = parseWorkbenchPageUrl({ url, projectId, pages, resources: defaultPageResourceCodec });
  if (destination?.resource?.projectId && destination.resource.projectId !== projectId)
    throw new Error("This link names a resource from a different project.");
  return destination;
};

export const openProjectPageUrl = async (input: ProjectNavigationInput & { href: string; projectId: string }) => {
  const pages = await projectPages(input.workbench, input.projectId);
  if (!projectDestination(input.href, input.projectId, pages))
    throw new Error("This page or document link is unavailable in its project.");
  assignProjectUrl(input, input.href);
};

/** Open a resource of another project with that project's configured opener. */
export const openProjectResource = async (
  input: ProjectNavigationInput & { resource: ResourceRef & { projectId: string } },
) => {
  const { projectId } = input.resource;
  const pages = await projectPages(input.workbench, projectId);
  const [opening] = await getApiClient().projects.resolveResourceOpenings(projectId, [
    canonicalDashboardResource(input.resource, projectId),
  ]);
  const target = opening?.target;
  if (!target) throw new Error("The configured resource opener is unavailable.");
  if (target.kind !== "page") throw new Error("This resource cannot be opened from another project.");
  const href = serializeWorkbenchPageUrl({
    projectId,
    location: {
      ...target,
      page: { ...target.page, extensionId: target.page.extensionId ?? input.resource.extensionId! },
    },
    pages,
    resources: defaultPageResourceCodec,
  });
  assignProjectUrl(input, href);
};

/** The dashboard path of a Prompt Studio page link, or `undefined` for other links. */
const dashboardPath = (href: string) => {
  if (isPromptStudioHref(href)) return /^pst:/i.test(href) ? undefined : href;
  try {
    const url = new URL(href);
    if (url.origin === window.location.origin && url.pathname.startsWith("/projects/"))
      return url.pathname + url.search + url.hash;
  } catch {
    // Other links are not Prompt Studio pages.
  }
};

const isDashboardHref = (href: string) => isPromptStudioHref(href) || dashboardPath(href) !== undefined;

/**
 * Open a Prompt Studio link in the app: a dashboard page path or a `pst://` resource link.
 * Links to another project switch to it, and Back returns to the source project.
 */
export const openDashboardHref = async (workbench: WorkbenchCore, href: string) => {
  const sourceProjectId = getDashboardSelectedProjectId(workbench);
  if (!sourceProjectId) throw new Error("Open a project before following this link.");
  if (/^pst:/i.test(href)) {
    const resource = parseResourceLink(href);
    if (!resource) throw new Error("This Prompt Studio resource link is invalid.");
    if (resource.projectId && resource.projectId !== sourceProjectId)
      return openProjectResource({
        workbench,
        resource: { ...resource, projectId: resource.projectId },
        sourceProjectId,
      });
    return openDashboardResource(workbench, { ...resource, projectId: sourceProjectId });
  }
  const path = dashboardPath(href);
  if (!path) throw new Error("This link does not open a Prompt Studio page.");
  const url = new URL(path, window.location.origin);
  let projectId: string;
  try {
    projectId = decodeURIComponent(url.pathname.split("/")[2] ?? "");
  } catch {
    throw new Error("This page link is malformed.");
  }
  if (projectId !== sourceProjectId)
    return openProjectPageUrl({ workbench, href: url.pathname + url.search, projectId, sourceProjectId });
  const pages = workbench.pages.listPages();
  const destination = projectDestination(url.pathname + url.search, projectId, pages);
  const page = destination && pages.find((item) => item.id === destination.pageId);
  if (!destination || !page) throw new Error("This page or document link is unavailable in this project.");
  await workbench.navigation.openTarget({
    kind: "page",
    page: page.ref,
    resource: destination.resource,
    section: destination.section,
    position: destination.position,
    params: destination.params,
  });
};

/** The workbench `href` opener: Prompt Studio links stay in the app, other links open a browser tab. */
export const createDashboardHrefOpener = (workbench: () => WorkbenchCore) => (href: string) =>
  isDashboardHref(href) ? openDashboardHref(workbench(), href) : globalThis.open(href, "_blank", "noopener,noreferrer");
