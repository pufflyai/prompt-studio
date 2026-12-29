import type {
  FileRendererSectionTarget,
  FileSourcePosition,
  PageDocumentDeclaration,
  PageLocation,
  PageParamDefinition,
  PageParams,
  PageRef,
  ResourceRef,
} from "./index";
import { isFileSourcePosition, normalizePageParams, pageParamsQuery, parsePageParams } from "./index";
import { defaultPageResourceCodec } from "./page-resource-codec";

export interface PageUrlDefinition {
  id: string;
  ref: PageRef;
  path: string;
  document?: PageDocumentDeclaration;
  params?: Readonly<Record<string, PageParamDefinition>>;
}
export interface PageResourceCodec {
  normalize(resource: ResourceRef): ResourceRef;
  toUri(resource: ResourceRef): string;
  fromUri(uri: string): ResourceRef | undefined;
}

const hostExtensionId = "pstdio";

const pageRefKey = (ref: PageRef) => `${ref.extensionId ?? ""}:page:${ref.id}`;

const pageForRef = (pages: readonly PageUrlDefinition[], ref: PageRef) =>
  pages.find((page) => pageRefKey(page.ref) === pageRefKey(ref));

/** The selected tab in a query. Extensions built before `<Tabs>` can own a param with that name, which then wins. */
const selectedTab = (page: PageUrlDefinition, tab: string | null | undefined) =>
  tab && !Object.hasOwn(page.params ?? {}, "tab") ? { tab } : undefined;

const encodePath = (path: string) =>
  path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");

const routePath = (projectId: string, page: PageUrlDefinition) => {
  const project = `/projects/${encodeURIComponent(projectId)}`;
  const path = encodePath(page.path);
  if (page.ref.extensionId === hostExtensionId) return path ? `${project}/${path}` : project;
  if (!page.ref.extensionId) throw new Error(`Page "${page.id}" has no extension id`);
  return `${project}/extensions/${encodeURIComponent(page.ref.extensionId)}/${path}`;
};

const normalizedSection = (value: unknown): FileRendererSectionTarget | undefined => {
  if (!value || typeof value !== "object" || !Array.isArray((value as { anchors?: unknown }).anchors)) return undefined;
  const anchors = (value as { anchors: unknown[] }).anchors;
  if (
    anchors.some(
      (anchor) =>
        !anchor ||
        typeof anchor !== "object" ||
        typeof (anchor as { id?: unknown }).id !== "string" ||
        typeof (anchor as { heading?: unknown }).heading !== "string" ||
        ((anchor as { occurrence?: unknown }).occurrence !== undefined &&
          (!Number.isInteger((anchor as { occurrence?: unknown }).occurrence) ||
            Number((anchor as { occurrence?: unknown }).occurrence) < 0)),
    )
  ) {
    return undefined;
  }
  return {
    anchors: anchors.map((anchor) => {
      const value = anchor as { id: string; heading: string; occurrence?: number };
      return {
        id: value.id,
        heading: value.heading,
        ...(value.occurrence !== undefined ? { occurrence: value.occurrence } : {}),
      };
    }),
  };
};

const serializeSection = (section: FileRendererSectionTarget) => {
  const normalized = normalizedSection(section);
  if (!normalized) throw new Error("Page location has an invalid section");
  return JSON.stringify(normalized);
};

const parseSection = (value: string) => {
  try {
    return normalizedSection(JSON.parse(value));
  } catch {
    return undefined;
  }
};

export const serializeWorkbenchPageUrl = (input: {
  projectId: string;
  location: PageLocation;
  pages: readonly PageUrlDefinition[];
  resources: PageResourceCodec;
}) => {
  const page = pageForRef(input.pages, input.location.page);
  if (!page) throw new Error(`Unknown page ref: ${pageRefKey(input.location.page)}`);
  const query = new URLSearchParams();
  if (input.location.resource) {
    query.set("resource", input.resources.toUri(input.resources.normalize(input.location.resource)));
  }
  const document = page.document && input.location.resource?.metadata?.[page.document.metadataKey];
  if (document !== undefined) {
    if (typeof document !== "string" || !document) throw new Error("Page location has an invalid document");
    query.set("document", document);
  }
  if (input.location.position) {
    if (
      !page.document ||
      typeof document !== "string" ||
      !document ||
      input.location.section ||
      !isFileSourcePosition(input.location.position)
    )
      throw new Error("Page location has an invalid source position");
    for (const key of ["line", "column", "endLine", "endColumn"] as const) {
      const value = input.location.position[key];
      if (value !== undefined) query.set(key, String(value));
    }
  }
  if (input.location.section) query.set("section", serializeSection(input.location.section));
  const selected = selectedTab(page, input.location.tab);
  if (selected) query.set("tab", selected.tab);
  const params = normalizePageParams(page.params, input.location.params);
  for (const [name, value] of pageParamsQuery(page.params, params)) query.append(name, value);
  const encoded = query.toString();
  const path = routePath(input.projectId, page);
  return encoded ? `${path}?${encoded}` : path;
};

const decodedSegments = (pathname: string) => {
  try {
    return pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
  } catch {
    return undefined;
  }
};

export const isWorkbenchProjectUrl = (urlValue: string, projectId: string) => {
  try {
    const url = new URL(urlValue, "http://workbench.local");
    const segments = decodedSegments(url.pathname);
    return Boolean(segments && segments[0] === "projects" && segments[1] === projectId);
  } catch {
    return false;
  }
};

const pageForRoute = (pages: readonly PageUrlDefinition[], extensionId: string, path: string) =>
  pages.find((page) => page.ref.extensionId === extensionId && page.path === path);

const parseResource = (uri: string, resources: PageResourceCodec): ResourceRef | undefined => {
  try {
    const resource = resources.fromUri(uri);
    return resource ? resources.normalize(resource) : undefined;
  } catch {
    return undefined;
  }
};

const parseSourcePosition = (
  url: URL,
  page: PageUrlDefinition,
  document: string | null,
  section?: FileRendererSectionTarget,
) => {
  const coordinates = Object.fromEntries(
    ["line", "column", "endLine", "endColumn"]
      .filter((key) => url.searchParams.has(key))
      .map((key) => {
        const raw = url.searchParams.get(key)!;
        return [key, /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN];
      }),
  );
  let position: FileSourcePosition | undefined;
  if (Object.keys(coordinates).length) {
    if (!page.document || document === null || section || !isFileSourcePosition(coordinates)) return false;
    position = coordinates;
  }
  return position;
};

export interface ParsedWorkbenchPageUrl {
  pageId: string;
  params?: PageParams;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
  /** The selected section of a page whose view has tabs. */
  tab?: string;
}

const pageForUrl = (url: URL, projectId: string, pages: readonly PageUrlDefinition[]) => {
  const segments = decodedSegments(url.pathname);
  if (!segments || segments[0] !== "projects" || segments[1] !== projectId) return undefined;
  const route = segments.slice(2);
  const hostPage = pageForRoute(pages, hostExtensionId, route.join("/"));
  if (hostPage) return hostPage;
  const extensionRoute = route[0] === "extensions" && route.length > 1;
  const extensionId = extensionRoute ? route[1] : hostExtensionId;
  const path = (extensionRoute ? route.slice(2) : route).join("/");
  if (!extensionId || (extensionRoute && !path)) return undefined;
  const page = pageForRoute(pages, extensionId, path);
  return page;
};

export const parseWorkbenchPageUrl = (input: {
  url: string;
  projectId: string;
  pages: readonly PageUrlDefinition[];
  resources: PageResourceCodec;
}): ParsedWorkbenchPageUrl | undefined => {
  let url: URL;
  try {
    url = new URL(input.url, "http://workbench.local");
  } catch {
    return undefined;
  }
  const page = pageForUrl(url, input.projectId, input.pages);
  if (!page) return undefined;

  for (const key of ["resource", "document", "section", "line", "column", "endLine", "endColumn"]) {
    if (url.searchParams.getAll(key).length > 1) return undefined;
  }
  const resourceValue = url.searchParams.get("resource");
  let resource = resourceValue ? parseResource(resourceValue, input.resources) : undefined;
  if (resourceValue !== null && !resource) return undefined;
  const document = url.searchParams.get("document");
  if (document !== null) {
    if (!document || !page.document || !resource) return undefined;
    resource = { ...resource, metadata: { [page.document.metadataKey]: document } };
  }
  const sectionValue = url.searchParams.get("section");
  const section = sectionValue ? parseSection(sectionValue) : undefined;
  if (sectionValue !== null && !section) return undefined;
  const position = parseSourcePosition(url, page, document, section);
  if (position === false) return undefined;
  const params = parsePageParams(page.params, url.searchParams);
  return {
    pageId: page.id,
    ...(params ? { params } : {}),
    ...(resource ? { resource } : {}),
    ...(section ? { section } : {}),
    ...(position ? { position } : {}),
    ...selectedTab(page, url.searchParams.get("tab")),
  };
};

/** Serialize a project page using the same resource encoding as the dashboard. */
export const serializePageUrl = (input: {
  projectId: string;
  page: PageUrlDefinition;
  params?: PageParams;
  resource?: ResourceRef;
  position?: FileSourcePosition;
  /** The section to open of a page whose view has tabs. */
  tab?: string;
}) =>
  serializeWorkbenchPageUrl({
    projectId: input.projectId,
    location: {
      page: input.page.ref,
      resource: input.resource,
      position: input.position,
      params: input.params,
      tab: input.tab,
    },
    pages: [input.page],
    resources: defaultPageResourceCodec,
  });

/** Resolve a dashboard URL against the caller's declared pages and project. */
export const parsePageUrl = (input: { url: string; projectId: string; pages: readonly PageUrlDefinition[] }) => {
  if (!input.url.startsWith("/") || input.url.startsWith("//")) return undefined;
  return parseWorkbenchPageUrl({ ...input, resources: defaultPageResourceCodec });
};
