import type { PageLocation, PageParams, PageRef } from "@pstdio/sdk/extensions";
import { isWorkbenchProjectUrl, parseWorkbenchPageUrl } from "pst-api-contracts";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import type { WorkbenchPageContribution, WorkbenchPageResourceCodec } from "../../registries/pages/page-registry";
import {
  normalizeDirectWorkbenchPageLocation,
  workbenchPageLocationRouteKey,
  workbenchPageRefKey,
} from "./page-location-normalization";
import type { ResolvedPageLocation, WorkbenchPageBrowserEntry, WorkbenchPageHistoryState } from "./page-location-types";

export const isPageHistoryState = (value: unknown): value is WorkbenchPageHistoryState => {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<WorkbenchPageHistoryState>;
  return (
    state.kind === "pstdio.page-location" &&
    typeof state.index === "number" &&
    typeof state.projectId === "string" &&
    ((state.location === undefined && state.routeKey === undefined) ||
      (typeof state.routeKey === "string" && Boolean(state.location && typeof state.location === "object")))
  );
};
const locationWithUrlState = (
  contextual: PageLocation,
  page: PageRef,
  url: { params?: PageParams; tab?: string },
): PageLocation | undefined => {
  if (workbenchPageRefKey(contextual.page) === workbenchPageRefKey(page)) {
    const { params: _params, tab: _tab, ...location } = contextual;
    return { ...location, ...(url.params && { params: url.params }), ...(url.tab && { tab: url.tab }) };
  }
  const parent = contextual.parent && locationWithUrlState(contextual.parent, page, url);
  return parent ? { ...contextual, parent } : undefined;
};
/** Adds each page's route under its extension's previous ID, so links written before a rename still open. */
export const withHistoricalPageRoutes = <T extends { ref: PageRef }>(pages: readonly T[]) =>
  pages.flatMap((page) => {
    const previous = page.ref.extensionId && historicalExtensionId(page.ref.extensionId);
    return previous && previous !== page.ref.extensionId
      ? [page, { ...page, ref: { ...page.ref, extensionId: previous } }]
      : [page];
  });

export const isProjectRootUrl = (url: string, projectId: string) =>
  new URL(url, "http://workbench.local").pathname.replace(/\/$/, "") === `/projects/${encodeURIComponent(projectId)}`;

/**
 * The state of a project root the user already visited. Back can reach it before the project loads, and only
 * a new visit reopens the last page.
 */
export const visitedProjectRoot = (entry: WorkbenchPageBrowserEntry, projectId: string) =>
  isProjectRootUrl(entry.url, projectId) &&
  isPageHistoryState(entry.state) &&
  entry.state.projectId === projectId &&
  !entry.state.unrestored
    ? entry.state
    : undefined;

export const isExplicitPageUrl = (url: string, projectId: string) =>
  isWorkbenchProjectUrl(url, projectId) && !isProjectRootUrl(url, projectId);

export const namesProjectPage = (entry: WorkbenchPageBrowserEntry, projectId: string) =>
  isExplicitPageUrl(entry.url, projectId) || Boolean(visitedProjectRoot(entry, projectId));

export const createPageUrlResolver =
  (input: {
    pages(): WorkbenchPageContribution[];
    resources: WorkbenchPageResourceCodec;
    normalize(location: PageLocation): ResolvedPageLocation;
    root?(): ResolvedPageLocation;
  }) =>
  (projectId: string, entry: WorkbenchPageBrowserEntry) => {
    if (input.root && isProjectRootUrl(entry.url, projectId)) return input.root();
    const pages = input.pages();
    const routes = withHistoricalPageRoutes(pages);
    const parsed = parseWorkbenchPageUrl({ url: entry.url, projectId, pages: routes, resources: input.resources });
    if (!parsed) return undefined;
    const direct = normalizeDirectWorkbenchPageLocation({ ...parsed, pages, resources: input.resources });
    if (!isPageHistoryState(entry.state) || entry.state.projectId !== projectId || !entry.state.location) return direct;
    const sourcePage = pages.find((page) => page.id === parsed.pageId)!;
    const current = locationWithUrlState(entry.state.location, sourcePage.ref, parsed);
    if (!current) return direct;
    const contextual = input.normalize(current);
    const directKey = workbenchPageLocationRouteKey(direct.location, input.resources, pages);
    const contextualKey = workbenchPageLocationRouteKey(contextual.location, input.resources, pages);
    const storedKey = workbenchPageLocationRouteKey(entry.state.location, input.resources, pages);
    if (entry.state.routeKey !== storedKey || contextualKey !== directKey) return direct;
    return contextual;
  };
