import { PstdioApiError } from "@pstdio/sdk/client";
import { type ChatLinkCandidate, type ChatLinkHandler, isGuessedChatLink, parseChatLink } from "@pstdio/ui/chat-links";
import {
  defaultPageResourceCodec,
  parseResourceLink,
  parseWorkbenchPageUrl,
  serializeWorkbenchPageUrl,
} from "pst-api-contracts";
import { type ResourceLinkSource, resourceLinkFallback, resourceLinkTarget } from "pst-api-contracts/extension-kernel";
import { getApiClient } from "@/lib/api";
import { getDashboardQueryClient } from "@/lib/query-client";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { executeExtensionCommand } from "@/shared/extensions/api";
import { getCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { beginDashboardNavigation } from "@/shared/workbench/navigation-request";
import { openProjectPageUrl, openProjectResource } from "@/shared/workbench/open-project-page-url";
import { resolveDashboardResourceOpening } from "@/shared/workbench/resource-openers";
import { workspaceFileQueryOptions, workspaceFolderQueryOptions } from "@/shared/workspaces/workspace-file-query";
import { workspaceFileResource } from "@/shared/workspaces/workspace-file-resource";
import { isAbsolutePathOutsideWorkspace, workspaceLinkPath } from "@/shared/workspaces/workspace-link-path";
import {
  createDashboardWorkspaceOptionResource,
  type DashboardWorkspaceOption,
} from "@/shared/workspaces/workspace-options";
import { toWorkbenchNavigationTarget } from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";
import type { PlacementIdentity } from "../../workbench/model/registries/layout/placement-identity";
import { resolveResourcePath, withSourcePosition } from "./resource-path-resolution";

interface SessionLinkHandlerInput {
  workbench: WorkbenchCore;
  projectId?: string;
  workspace?: DashboardWorkspaceOption;
  origin: string;
  /** The panel showing the conversation; its links preview beside it. */
  sourceRegion?: () => ResourceLinkSource["region"];
  sourcePlacement?: PlacementIdentity;
  revealInFileManager?(path: string): Promise<void>;
  onError(message: string, fallback?: { label: string; open(): Promise<void> }): void;
}

const sessionWorkspace = (input: SessionLinkHandlerInput) => {
  const { workspace } = input;
  if (!workspace) throw new Error("The conversation workspace is unavailable.");
  if (workspace.executionKind !== "local") throw new Error("Remote workspace files are unavailable.");
  if (!workspace.supportsFiles) throw new Error("This workspace does not support files.");
  return workspace;
};

const resolveWorkspaceFile = async (
  input: SessionLinkHandlerInput,
  parsed: Extract<ReturnType<typeof parseChatLink>, { kind: "file" }>,
  pages: ReturnType<WorkbenchCore["pages"]["listPages"]>,
  resources: typeof defaultPageResourceCodec,
  signal?: AbortSignal,
) => {
  const workspace = sessionWorkspace(input);
  const path = workspaceLinkPath(parsed.path, workspace.workspacePath);
  const resource = workspaceFileResource(createDashboardWorkspaceOptionResource(workspace, input.projectId), path);
  const [opening] = await getApiClient().projects.resolveResourceOpenings(input.projectId!, [resource], { signal });
  if (!opening?.target) throw new Error("The configured workspace file opener is unavailable.");
  const target = withSourcePosition(
    opening.target,
    parsed.position,
    (page) =>
      pages.find((item) => item.ref.extensionId === page.extensionId && item.ref.id === page.id)?.document?.metadataKey,
  );
  return {
    kind: "navigation" as const,
    target,
    href:
      target.kind === "page"
        ? serializeWorkbenchPageUrl({ projectId: input.projectId!, location: target, pages, resources })
        : null,
  };
};

const fileManagerDestination = (input: SessionLinkHandlerInput, candidate: ChatLinkCandidate) => {
  const { workspace, revealInFileManager } = input;
  if (
    !revealInFileManager ||
    !workspace?.workspacePath ||
    workspace.device ||
    workspace.executionKind !== "local" ||
    isGuessedChatLink(candidate)
  )
    return;
  const parsed = parseChatLink(candidate, input.origin);
  if (parsed?.kind === "file" && isAbsolutePathOutsideWorkspace(parsed.path, workspace.workspacePath))
    return { kind: "file-manager" as const, href: null, open: () => revealInFileManager(parsed.path) };
};

const hasWorkspaceFile = async (input: SessionLinkHandlerInput, linkPath: string) => {
  const workspace = sessionWorkspace(input);
  const path = workspaceLinkPath(linkPath, workspace.workspacePath);
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const queries = getDashboardQueryClient();
  const listing = await queries.fetchQuery(workspaceFolderQueryOptions(workspace.id, folder));
  if (listing.entries.some((entry) => entry.type === "file" && entry.path === path)) return true;
  if (!listing.truncated) return false;
  // Listings stop at 500 entries, so ask a large folder for the file itself.
  return queries.fetchQuery(workspaceFileQueryOptions(workspace.id, path)).then(
    () => true,
    (error) => error instanceof PstdioApiError && (error.status === 413 || error.status === 415),
  );
};

// A resource without a project belongs to the conversation project.
const chatResource = (projectId: string, uri: string) => {
  const resource = parseResourceLink(uri);
  if (!resource) throw new Error("This Prompt Studio resource link is invalid.");
  return { ...resource, projectId: resource.projectId ?? projectId };
};

const resolveLinkedResource = async (
  input: SessionLinkHandlerInput,
  candidate: ChatLinkCandidate,
  signal?: AbortSignal,
) => {
  const parsed = parseChatLink(candidate, input.origin);
  if (!input.projectId) return null;
  if (parsed?.kind !== "file") return null;
  const workspace = sessionWorkspace(input);
  const path = workspaceLinkPath(parsed.path, workspace.workspacePath);
  return resolveResourcePath({
    projectId: input.projectId,
    workspaceId: workspace.id,
    path,
    position: parsed.position,
    kinds: getCachedDashboardExtensionMetadata(input.projectId)?.resourceKinds ?? [],
    documentKey: (page) =>
      input.workbench.pages
        .listPages()
        .find((item) => item.ref.id === page.id && item.ref.extensionId === page.extensionId)?.document?.metadataKey,
    execute: async (command, params) => {
      const response = await executeExtensionCommand(
        input.projectId!,
        command,
        { params, source: "dashboard" },
        signal,
      );
      if (!response.outcome.ok) throw new Error("Could not resolve the resource path.");
      return response.outcome.value;
    },
  });
};

export const createSessionLinkHandler = (input: SessionLinkHandlerInput): ChatLinkHandler => {
  const resolve = (candidate: ChatLinkCandidate) => {
    const parsed = parseChatLink(candidate, input.origin);
    if (!parsed) throw new Error("This text is not a file link.");
    if (parsed.kind === "invalid") throw new Error(parsed.reason);
    if (!input.projectId) throw new Error("The conversation has no project.");
    const pages = input.workbench.pages.listPages();
    const resources = defaultPageResourceCodec;
    if (parsed.kind === "page" || parsed.kind === "external") {
      const url = new URL(parsed.href, input.origin);
      if (url.origin !== input.origin || !url.pathname.startsWith("/projects/")) return undefined;
      const projectId = decodeURIComponent(url.pathname.split("/")[2] ?? "");
      if (projectId !== input.projectId)
        return { kind: "project" as const, projectId, href: url.pathname + url.search };
      const destination = parseWorkbenchPageUrl({
        url: url.pathname + url.search,
        projectId: input.projectId,
        pages,
        resources,
      });
      if (!destination) throw new Error("This page or document link is unavailable in the conversation project.");
      const page = pages.find((page) => page.id === destination.pageId)!;
      const target = {
        kind: "page" as const,
        page: page.ref,
        resource: destination.resource,
        section: destination.section,
        tab: destination.tab,
        position: destination.position,
      };
      return {
        kind: "page" as const,
        target,
        href: serializeWorkbenchPageUrl({ projectId: input.projectId, location: target, pages, resources }),
      };
    }
    return undefined;
  };
  const resolveFile = (candidate: ChatLinkCandidate, signal?: AbortSignal) => {
    const parsed = parseChatLink(candidate, input.origin);
    return parsed?.kind === "file" && input.projectId
      ? resolveWorkspaceFile(input, parsed, input.workbench.pages.listPages(), defaultPageResourceCodec, signal)
      : undefined;
  };
  const resolveDestination = async (candidate: ChatLinkCandidate, signal: AbortSignal) => {
    const fileManager = fileManagerDestination(input, candidate);
    if (fileManager) return fileManager;
    const parsed = parseChatLink(candidate, input.origin);
    if (parsed?.kind === "resource" && input.projectId) {
      const resource = chatResource(input.projectId, parsed.uri);
      if (resource.projectId !== input.projectId) return { kind: "project-resource" as const, resource };
      const opening = await resolveDashboardResourceOpening(input.workbench, resource, signal);
      return { kind: "navigation" as const, target: opening.target!, href: null };
    }
    const owned = await resolveLinkedResource(input, candidate, signal);
    if (owned) return { kind: "navigation" as const, target: owned.target, href: null };
    return resolve(candidate) ?? (await resolveFile(candidate, signal));
  };
  type LinkedDestination = Exclude<
    NonNullable<Awaited<ReturnType<typeof resolveDestination>>>,
    { kind: "project" | "project-resource" | "file-manager" }
  >;
  const linkedOpening = (
    target: LinkedDestination["target"],
    retry: () => Promise<void>,
    useRegisteredOpening: boolean,
  ) => {
    if (useRegisteredOpening) return { target };
    const registered = resourceLinkFallback(target);
    return {
      target: resourceLinkTarget(target, { region: input.sourceRegion?.() }),
      fallback: registered
        ? { label: registered.kind === "page" ? "Open in Main" : "Open using default placement", open: retry }
        : undefined,
    };
  };
  const openDestination = async (
    label: string,
    destinationFor: (signal: AbortSignal) => ReturnType<typeof resolveDestination>,
    invocation = input.workbench.viewers.captureContext(input.sourcePlacement),
    useRegisteredOpening = false,
  ) => {
    if (!input.projectId || getDashboardSelectedProjectId(input.workbench) !== input.projectId) return;
    if (invocation.isViewerCurrent?.() === false) return;
    const request = beginDashboardNavigation(input.workbench, input.projectId);
    const isCurrent = () => request.isCurrent() && invocation.isViewerCurrent?.() !== false;
    let fallback: Parameters<SessionLinkHandlerInput["onError"]>[1];
    try {
      const destination = await destinationFor(request.signal);
      if (!isCurrent() || !destination) return;
      switch (destination.kind) {
        case "file-manager":
          await destination.open();
          return;
        case "project":
          await openProjectPageUrl({
            workbench: input.workbench,
            href: destination.href,
            projectId: destination.projectId,
            sourceProjectId: input.projectId!,
            isCurrent,
          });
          return;
        case "project-resource":
          await openProjectResource({
            workbench: input.workbench,
            resource: destination.resource,
            sourceProjectId: input.projectId!,
            isCurrent,
          });
          return;
      }
      const opening = linkedOpening(
        destination.target,
        () => openDestination(label, async () => destination, invocation, true),
        useRegisteredOpening,
      );
      fallback = opening.fallback;
      await input.workbench.navigation.openTarget(toWorkbenchNavigationTarget(opening.target), invocation);
    } catch (error) {
      if (!isCurrent()) return;
      input.onError(`${label}: ${error instanceof Error ? error.message : "Could not open this link."}`, fallback);
    } finally {
      request.dispose();
    }
  };
  return {
    async resolveResource(candidate) {
      try {
        if (fileManagerDestination(input, candidate)) return { href: null };
        const parsed = parseChatLink(candidate, input.origin);
        if (parsed?.kind === "resource" && input.projectId) {
          // A configured opener may execute a command. Rendering must not invoke it.
          const resource = chatResource(input.projectId, parsed.uri);
          return { icon: input.workbench.resources.getKind(resource.type, resource.extensionId)?.icon, href: null };
        }
        const owned = await resolveLinkedResource(input, candidate);
        if (owned)
          return {
            label: owned.resource.label ?? owned.resource.shorthand ?? owned.resource.id,
            icon:
              owned.resource.icon ??
              input.workbench.resources.getKind(owned.resource.type, owned.resource.extensionId)?.icon,
            href:
              owned.target.kind === "page"
                ? serializeWorkbenchPageUrl({
                    projectId: input.projectId!,
                    location: owned.target,
                    pages: input.workbench.pages.listPages(),
                    resources: defaultPageResourceCodec,
                  })
                : null,
          };
        if (parsed?.kind === "file" && isGuessedChatLink(candidate) && !(await hasWorkspaceFile(input, parsed.path)))
          return null;
        const destination = resolve(candidate) ?? (await resolveFile(candidate));
        return destination ? { href: destination.href } : null;
      } catch {
        return null;
      }
    },
    async resolveImageSource(source) {
      try {
        const parsed = parseChatLink({ source, origin: "markdown" }, input.origin);
        if (parsed?.kind !== "file" || parsed.position) return null;
        const workspace = sessionWorkspace(input);
        const path = workspaceLinkPath(parsed.path, workspace.workspacePath);
        const file = await getDashboardQueryClient().fetchQuery(workspaceFileQueryOptions(workspace.id, path));
        return file.encoding === "base64" ? (file.data_url ?? null) : null;
      } catch {
        return null;
      }
    },
    // Sites usually share one icon, so each site is asked once. A failed answer is remembered as no icon,
    // because messages render often and would otherwise ask again each time.
    async resolveIcon(href) {
      return getDashboardQueryClient().fetchQuery({
        queryKey: ["link-icons", new URL(href).origin],
        queryFn: ({ signal }) =>
          getApiClient()
            .linkIcons.get(href, { signal })
            .then(
              (icon) => icon.data_url,
              () => null,
            ),
        staleTime: Number.POSITIVE_INFINITY,
      });
    },
    describe(candidate) {
      try {
        if (fileManagerDestination(input, candidate)) return `Show ${candidate.source} in the file manager`;
      } catch {
        // Opening an invalid path reports the error through the chat link notice.
      }
      return `Open ${candidate.source}${input.workspace ? ` in workspace ${input.workspace.title}` : ""}`;
    },
    resolveHref(candidate) {
      try {
        return resolve(candidate)?.href ?? null;
      } catch {
        return null;
      }
    },
    open: (candidate) => openDestination(candidate.source, (signal) => resolveDestination(candidate, signal)),
    openSession: (sessionId) =>
      openDestination("Sending session", async (signal) => {
        const opening = await resolveDashboardResourceOpening(
          input.workbench,
          { type: "session", extensionId: "pstdio", id: sessionId, projectId: input.projectId },
          signal,
        );
        return { kind: "navigation", target: opening.target!, href: null };
      }),
  };
};
