import type {
  FileRendererSectionTarget,
  FileSourcePosition,
  NavigationTargetPage,
  PageLocation,
  PageParams,
  PageRef,
  ResourceRef,
} from "@pstdio/sdk/extensions";
import { isFileSourcePosition } from "@pstdio/sdk/extensions";
import { normalizePageParams, pageResourceStorageKey } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { WorkbenchPageContribution, WorkbenchPageResourceCodec } from "../../registries/pages/page-registry";
import { preserveResourceReopenAuthority } from "../../registries/resources/resource-reopen";
import { canonicalPosition, canonicalSection } from "./canonical-view-position";
import { resolvePageGroupDefault } from "./page-group-default";

export const workbenchPageRefKey = (ref: PageRef) => `${canonicalExtensionId(ref.extensionId ?? "")}:page:${ref.id}`;

const pageForRef = (pages: readonly WorkbenchPageContribution[], ref: PageRef) =>
  pages.find((page) => workbenchPageRefKey(page.ref) === workbenchPageRefKey(ref));

const pageForId = (pages: readonly WorkbenchPageContribution[], pageId: string) =>
  pages.find((page) => page.id === pageId);

const cloneMetadata = (metadata: ResourceRef["metadata"]) => {
  if (!metadata) return undefined;
  return JSON.parse(JSON.stringify(metadata)) as NonNullable<ResourceRef["metadata"]>;
};

const canonicalResource = (resource: ResourceRef | undefined, resources: WorkbenchPageResourceCodec) => {
  if (!resource) return undefined;
  const normalized = resources.normalize(
    resource.extensionId ? { ...resource, extensionId: canonicalExtensionId(resource.extensionId) } : resource,
  );
  if (!normalized.type || !normalized.id) throw new Error("Page resource has no canonical type or id");
  const canonical = {
    type: normalized.type,
    id: normalized.id,
    ...(normalized.projectId ? { projectId: normalized.projectId } : {}),
    ...(normalized.label ? { label: normalized.label } : {}),
    ...(normalized.shorthand ? { shorthand: normalized.shorthand } : {}),
    ...(normalized.icon ? { icon: normalized.icon } : {}),
    ...(normalized.iconColor ? { iconColor: normalized.iconColor } : {}),
    ...(normalized.iconLabel ? { iconLabel: normalized.iconLabel } : {}),
    ...(normalized.extensionId ? { extensionId: normalized.extensionId } : {}),
    ...(normalized.device ? { device: Object.freeze({ ...normalized.device }) } : {}),
    ...(normalized.metadata ? { metadata: cloneMetadata(normalized.metadata) } : {}),
  };
  return preserveResourceReopenAuthority(resource, Object.freeze(canonical));
};

const canonicalPageRef = (page: WorkbenchPageContribution) =>
  Object.freeze({ extensionId: page.ref.extensionId, kind: "page" as const, id: page.ref.id });

const sectionKey = (section: FileRendererSectionTarget | undefined) => (section ? JSON.stringify(section) : "");

const resourceKey = (location: PageLocation, resources: WorkbenchPageResourceCodec) =>
  location.resource
    ? pageResourceStorageKey(
        resources.normalize(
          location.resource.extensionId
            ? { ...location.resource, extensionId: canonicalExtensionId(location.resource.extensionId) }
            : location.resource,
        ),
        resources,
      )
    : "";

// Same page and resource identity. The section is a position inside that resource.
const sharesPageResource = (left: PageLocation, right: PageLocation, resources: WorkbenchPageResourceCodec) =>
  workbenchPageRefKey(left.page) === workbenchPageRefKey(right.page) &&
  resourceKey(left, resources) === resourceKey(right, resources);

export const workbenchPageLocationRouteKey = (
  location: PageLocation,
  resources: WorkbenchPageResourceCodec,
  pages: readonly WorkbenchPageContribution[] = [],
) => {
  const declaration = pageForRef(pages, location.page)?.document;
  const document = declaration ? location.resource?.metadata?.[declaration.metadataKey] : undefined;
  return JSON.stringify([
    workbenchPageRefKey(location.page),
    resourceKey(location, resources),
    document ?? null,
    location.position
      ? [
          location.position.line,
          location.position.column ?? 1,
          location.position.endLine ?? null,
          location.position.endColumn ?? null,
        ]
      : null,
    sectionKey(location.section),
  ]);
};

export const workbenchPageLocationKey = (
  location: PageLocation,
  resources: WorkbenchPageResourceCodec,
  pages: readonly WorkbenchPageContribution[] = [],
): string => {
  const own = workbenchPageLocationRouteKey(location, resources, pages);
  return location.parent ? `${own}>${workbenchPageLocationKey(location.parent, resources, pages)}` : own;
};

export const workbenchPageLocationsEqual = (
  left: PageLocation | undefined,
  right: PageLocation | undefined,
  resources: WorkbenchPageResourceCodec,
  pages: readonly WorkbenchPageContribution[] = [],
) => {
  let a = left;
  let b = right;
  while (a && b) {
    if (
      workbenchPageLocationRouteKey(a, resources, pages) !== workbenchPageLocationRouteKey(b, resources, pages) ||
      a.tab !== b.tab ||
      JSON.stringify(a.params ?? {}) !== JSON.stringify(b.params ?? {})
    )
      return false;
    a = a.parent;
    b = b.parent;
  }
  return a === b;
};

const createLocation = (input: {
  page: WorkbenchPageContribution;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
  params?: PageParams;
  tab?: string;
  parent?: PageLocation;
  resources: WorkbenchPageResourceCodec;
}) => {
  const key = input.page.document?.metadataKey;
  const document = key ? input.resource?.metadata?.[key] : undefined;
  if (document !== undefined && (typeof document !== "string" || !document))
    throw new Error("Page location has an invalid document");
  if (input.position && (!key || !document || input.section || !isFileSourcePosition(input.position)))
    throw new Error("Page location has an invalid source position");
  return Object.freeze({
    page: canonicalPageRef(input.page),
    ...(input.params ? { params: input.params } : {}),
    ...(input.tab ? { tab: input.tab } : {}),
    ...(input.resource ? { resource: canonicalResource(input.resource, input.resources) } : {}),
    ...(input.section ? { section: canonicalSection(input.section) } : {}),
    ...(input.position
      ? {
          position: canonicalPosition(input.position),
        }
      : {}),
    ...(input.parent ? { parent: input.parent } : {}),
  }) as PageLocation;
};

const declaredParent = (input: {
  page: WorkbenchPageContribution;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
  seen: Set<string>;
}): PageLocation | undefined => {
  if (!input.page.parentId) return undefined;
  const parent = pageForId(input.pages, input.page.parentId);
  if (!parent) throw new Error(`Unknown parent page: ${input.page.parentId}`);
  return normalizeResolvedLocation({
    page: parent,
    pages: input.pages,
    resources: input.resources,
    seen: input.seen,
  });
};

const locationFields = (location: Pick<PageLocation, "resource" | "section" | "position" | "params" | "tab">) => ({
  resource: location.resource,
  section: location.section,
  position: location.position,
  params: location.params,
  tab: location.tab,
});

const normalizeResolvedLocation = (input: {
  page: WorkbenchPageContribution;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
  seen: Set<string>;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
  params?: PageParams;
  tab?: string;
  parent?: PageLocation;
}): PageLocation => {
  const candidate = createLocation({
    page: input.page,
    resources: input.resources,
    ...(input.resource ? { resource: input.resource } : {}),
    ...(input.section ? { section: input.section } : {}),
    ...(input.position ? { position: input.position } : {}),
    ...(input.params ? { params: input.params } : {}),
    ...(input.tab ? { tab: input.tab } : {}),
  });
  const routeKey = workbenchPageLocationRouteKey(candidate, input.resources, input.pages);
  if (input.seen.has(routeKey)) throw new Error(`Page location parent cycle reaches ${input.page.id}`);
  const seen = new Set(input.seen).add(routeKey);
  const parent =
    input.parent ?? declaredParent({ page: input.page, pages: input.pages, resources: input.resources, seen });
  return createLocation({
    page: input.page,
    resources: input.resources,
    ...(candidate.resource ? { resource: candidate.resource } : {}),
    ...(candidate.section ? { section: candidate.section } : {}),
    ...(candidate.position ? { position: candidate.position } : {}),
    ...(candidate.params ? { params: candidate.params } : {}),
    ...(candidate.tab ? { tab: candidate.tab } : {}),
    ...(parent ? { parent } : {}),
  });
};

// A page that re-targets its own resource, such as selecting another file in the open
// workspace, keeps its place in the hierarchy instead of falling back to its declared parent.
const inheritedParent = (
  candidate: PageLocation,
  active: PageLocation | undefined,
  resources: WorkbenchPageResourceCodec,
) => (active?.parent && sharesPageResource(candidate, active, resources) ? active.parent : undefined);

// Naming only a section of the open page keeps the resource and the parameters it shows.
const shownContent = (
  target: NavigationTargetPage,
  active: PageLocation | undefined,
  resources: WorkbenchPageResourceCodec,
) => {
  if (!target.tab || !active || workbenchPageRefKey(active.page) !== workbenchPageRefKey(target.page)) return;
  const { resource = active.resource } = target;
  const same = sharesPageResource({ page: active.page, ...(resource ? { resource } : {}) }, active, resources);
  return { resource, params: same ? active.params : undefined };
};

const normalizePageTarget = (input: {
  target: NavigationTargetPage;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
  seen: Set<string>;
  active?: PageLocation;
}): { pageId: string; location: PageLocation; open?: NavigationTargetPage["open"] } => {
  const page = pageForRef(input.pages, input.target.page);
  if (!page) throw new Error(`Unknown page: ${workbenchPageRefKey(input.target.page)}`);
  const shown = shownContent(input.target, input.active, input.resources);
  const resource = input.target.resource ?? shown?.resource;
  const candidate = createLocation({
    page,
    resources: input.resources,
    ...(resource ? { resource } : {}),
    ...(input.target.section ? { section: input.target.section } : {}),
    ...(input.target.position ? { position: { ...input.target.position } } : {}),
    params: normalizePageParams(page.params, input.target.params ?? shown?.params),
    ...(input.target.tab ? { tab: input.target.tab } : {}),
  });
  const routeKey = workbenchPageLocationRouteKey(candidate, input.resources, input.pages);
  if (input.seen.has(routeKey)) throw new Error(`Page location parent cycle reaches ${page.id}`);
  const seen = new Set(input.seen).add(routeKey);
  const contextualParent = input.target.parent
    ? normalizePageTarget({ target: input.target.parent, pages: input.pages, resources: input.resources, seen })
        .location
    : inheritedParent(candidate, input.active, input.resources);
  const location = normalizeResolvedLocation({
    page,
    pages: input.pages,
    resources: input.resources,
    seen: input.seen,
    ...(candidate.resource ? { resource: candidate.resource } : {}),
    ...(candidate.section ? { section: candidate.section } : {}),
    ...(candidate.position ? { position: candidate.position } : {}),
    ...(candidate.params ? { params: candidate.params } : {}),
    ...(candidate.tab ? { tab: candidate.tab } : {}),
    ...(contextualParent ? { parent: contextualParent } : {}),
  });
  return { pageId: page.id, location, ...(input.target.open ? { open: input.target.open } : {}) };
};

export const normalizeWorkbenchPageTarget = (input: {
  target: NavigationTargetPage;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
  active?: PageLocation;
}) =>
  resolvePageGroupDefault(normalizePageTarget({ ...input, seen: new Set() }), input.pages, (target) =>
    normalizePageTarget({ ...input, target, active: undefined, seen: new Set() }),
  );

export const normalizeWorkbenchPageLocation = (input: {
  location: PageLocation;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
}) => {
  const normalize = (location: PageLocation, seen: Set<string>): { pageId: string; location: PageLocation } => {
    const page = pageForRef(input.pages, location.page);
    if (!page) throw new Error(`Unknown page: ${workbenchPageRefKey(location.page)}`);
    const candidate = createLocation({
      page,
      resources: input.resources,
      ...(location.resource ? { resource: location.resource } : {}),
      ...(location.section ? { section: location.section } : {}),
      ...(location.position ? { position: location.position } : {}),
      params: normalizePageParams(page.params, location.params, false),
      ...(location.tab ? { tab: location.tab } : {}),
    });
    const routeKey = workbenchPageLocationRouteKey(candidate, input.resources, input.pages);
    if (seen.has(routeKey)) throw new Error(`Page location parent cycle reaches ${page.id}`);
    const nextSeen = new Set(seen).add(routeKey);
    const explicitParent = location.parent ? normalize(location.parent, nextSeen).location : undefined;
    return {
      pageId: page.id,
      location: normalizeResolvedLocation({
        page,
        pages: input.pages,
        resources: input.resources,
        seen,
        ...locationFields(candidate),
        ...(explicitParent ? { parent: explicitParent } : {}),
      }),
    };
  };
  return resolvePageGroupDefault(normalize(input.location, new Set()), input.pages, (target) =>
    normalizePageTarget({ ...input, target, seen: new Set() }),
  );
};

export const normalizeDirectWorkbenchPageLocation = (input: {
  pageId: string;
  pages: readonly WorkbenchPageContribution[];
  resources: WorkbenchPageResourceCodec;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
  params?: PageParams;
  tab?: string;
}) => {
  const page = pageForId(input.pages, input.pageId);
  if (!page) throw new Error(`Unknown page: ${input.pageId}`);
  return resolvePageGroupDefault(
    {
      pageId: page.id,
      location: normalizeResolvedLocation({
        page,
        pages: input.pages,
        resources: input.resources,
        seen: new Set(),
        ...(input.resource ? { resource: input.resource } : {}),
        ...(input.section ? { section: input.section } : {}),
        ...(input.position ? { position: input.position } : {}),
        ...(input.params ? { params: input.params } : {}),
        ...(input.tab ? { tab: input.tab } : {}),
      }),
    },
    input.pages,
    (target) => normalizePageTarget({ ...input, target, seen: new Set() }),
  );
};
