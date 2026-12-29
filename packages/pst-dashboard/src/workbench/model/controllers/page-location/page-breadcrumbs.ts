import { isLocalizedString, type NavigationTargetPage, type PageLocation, type PageRef } from "@pstdio/sdk/extensions";
import type { NavigationTreeRegistry } from "../../registries/navigation/navigation-tree-registry";
import type {
  WorkbenchPageContribution,
  WorkbenchPageRegistry,
  WorkbenchPageResourceCodec,
} from "../../registries/pages/page-registry";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { createDisposable } from "../../shared/disposable";
import type { WorkbenchBreadcrumbController, WorkbenchBreadcrumbItem } from "../breadcrumbs/breadcrumb-registry";
import { leavesProjectNavigation, type NavigationLevelModes } from "./navigation-level";
import type { WorkbenchPageLocationController } from "./page-location-controller";
import { pageLocationTarget } from "./page-location-target";

const pageRefKey = (ref: PageRef) => `${ref.extensionId ?? ""}:${ref.id}`;
const locationsFromRoot = (location: PageLocation): PageLocation[] =>
  location.parent ? [...locationsFromRoot(location.parent), location] : [location];
const pageTitle = (page: WorkbenchPageContribution) => {
  if (page.title === undefined) return page.ref.id;
  if (!isLocalizedString(page.title)) return page.title;
  return page.title.default ?? page.title.$l10n;
};
const hasOwnMainView = (page: WorkbenchPageContribution | undefined, location: PageLocation) =>
  page?.view && (!page.resource || Boolean(location.resource));
const placeholderBreadcrumb = (page: WorkbenchPageContribution | undefined, isEmptyCurrentPage: boolean) => {
  const empty = page?.empty;
  return isEmptyCurrentPage && empty && "view" in empty ? empty.breadcrumb : undefined;
};
const resourceSubpage = (location: PageLocation, resources: WorkbenchPageResourceCodec) => {
  const parent = location.parent;
  return Boolean(
    location.resource &&
      parent?.resource &&
      pageRefKey(location.page) !== pageRefKey(parent.page) &&
      resources.toUri(resources.normalize(location.resource)) === resources.toUri(resources.normalize(parent.resource)),
  );
};
const breadcrumbPresentation = (
  location: PageLocation,
  page: WorkbenchPageContribution | undefined,
  resources: WorkbenchPageResourceCodec,
) => {
  const isResourceSubpage = resourceSubpage(location, resources);
  return {
    title: (!isResourceSubpage && location.resource?.label) || (page ? pageTitle(page) : location.page.id),
    icon: isResourceSubpage ? (page?.icon ?? location.resource?.icon) : (location.resource?.icon ?? page?.icon),
  };
};
export const createWorkbenchPageBreadcrumbItems = (input: {
  location: PageLocation;
  pages: readonly WorkbenchPageContribution[];
  navigationTrees: NavigationTreeRegistry;
  modes: NavigationLevelModes;
  resources: WorkbenchPageResourceCodec;
  navigate(target: NavigationTargetPage): void;
}): WorkbenchBreadcrumbItem[] => {
  const pagesByRef = new Map(input.pages.map((page) => [pageRefKey(page.ref), page]));
  const locations = locationsFromRoot(input.location);
  return locations.map((location, index) => {
    const page = pagesByRef.get(pageRefKey(location.page));
    const isCurrent = index === locations.length - 1;
    const presentation = placeholderBreadcrumb(page, isCurrent && !hasOwnMainView(page, location));
    const base = breadcrumbPresentation(location, page, input.resources);
    const item: WorkbenchBreadcrumbItem = {
      title: presentation?.label ?? base.title,
      icon: presentation?.icon ?? base.icon,
      ...(presentation?.menu ? { menu: presentation.menu } : {}),
      ...(leavesProjectNavigation(location, input) ? { startsLevel: true } : {}),
      ...(!presentation && location.resource ? { resource: input.resources.normalize(location.resource) } : {}),
    };
    if (!isCurrent && (location.resource || hasOwnMainView(page, location)))
      item.onClick = () => input.navigate(pageLocationTarget(location));
    return item;
  });
};
export const setWorkbenchPageBreadcrumbs = (input: {
  breadcrumbs: WorkbenchBreadcrumbController;
  location: PageLocation;
  pages: readonly WorkbenchPageContribution[];
  navigationTrees: NavigationTreeRegistry;
  modes: NavigationLevelModes;
  resources: WorkbenchPageResourceCodec;
  navigate(target: NavigationTargetPage): void;
}) => input.breadcrumbs.setItems(createWorkbenchPageBreadcrumbItems(input));
export const connectWorkbenchPageBreadcrumbs = (input: {
  breadcrumbs: WorkbenchBreadcrumbController;
  locations: WorkbenchPageLocationController;
  pages: WorkbenchPageRegistry<unknown>;
  navigationTrees: NavigationTreeRegistry;
  modes: NavigationLevelModes;
  resources: WorkbenchPageResourceCodec;
}) => {
  let ownedBreadcrumbs:
    | {
        dispose(): void;
      }
    | undefined;
  const sync = () => {
    const state = input.pages.store.getState();
    if (!state.activePageId || !state.location) {
      ownedBreadcrumbs?.dispose();
      ownedBreadcrumbs = undefined;
      return;
    }
    ownedBreadcrumbs?.dispose();
    ownedBreadcrumbs = setWorkbenchPageBreadcrumbs({
      breadcrumbs: input.breadcrumbs,
      location: state.location,
      pages: Object.values(state.pages),
      navigationTrees: input.navigationTrees,
      modes: input.modes,
      resources: input.resources,
      navigate: (target) => {
        input.locations.navigate(target);
      },
    });
  };
  const subscription = getWorkbenchPageRegistryInternals(input.pages).onDidCommit(sync);
  sync();
  return createDisposable(() => {
    subscription.dispose();
    ownedBreadcrumbs?.dispose();
  });
};
