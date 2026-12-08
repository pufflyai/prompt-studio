import { matchesQueryDependency, resourceKey, viewDataEvents } from "@pstdio/sdk/extensions";
import {
  subscribeToExtensionEventFeed,
  subscribeToExtensionEventReset,
} from "@/shared/extensions/extension-webview-broadcast";
import { canonicalDashboardResource } from "@/shared/extensions/resource-identity";
import type { DashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import type { ResourceRef, WorkbenchModuleContext } from "@/workbench/public/index";
import type { ExecuteDashboardExtensionCommand } from "./extension-command-handler";
import { toDashboardExtensionResource } from "./extension-kanban-adapter";
import {
  resolutionFromResult,
  resourceResolutionRequest,
  sameResourceReference,
} from "./extension-resource-resolution";

interface PlacementResourceSyncInput {
  projectId: string;
  metadata: Pick<DashboardExtensionMetadata, "resourceKinds" | "resourcePresentations">;
  executeCommand: ExecuteDashboardExtensionCommand;
}
// Workspace capabilities can change file access for any extension resource.
export const isResourceRefreshEvent = (id: string, extensionId: string) =>
  id.startsWith(`${extensionId}.`) || id === viewDataEvents.workspacesChanged.id;

const resolvedPlacementResource = (value: unknown, resource: ResourceRef, batch: boolean) =>
  resolutionFromResult(value, {
    batch,
    open: resource,
    identityOf: (candidate) =>
      candidate
        ? resourceKey({
            ...candidate,
            extensionId: candidate.extensionId ?? resource.extensionId,
            projectId: candidate.projectId ?? resource.projectId,
          })
        : undefined,
  })?.resource;

export const refreshWorkbenchResource = (ctx: WorkbenchModuleContext, resource: ResourceRef) => {
  const referenceKey = ctx.pages.resourceReferenceKey;
  const placements = Object.values(ctx.layout.getLayout().regions)
    .flatMap((region) => region.widgets)
    .filter((placement) => placement.resource && referenceKey(placement.resource) === referenceKey(resource));
  const merged = (current: ResourceRef) => ({
    ...current,
    ...resource,
    metadata: { ...current.metadata, ...resource.metadata },
  });
  const needsRefresh = (current: ResourceRef) =>
    referenceKey(current) === referenceKey(resource) && !sameResourceReference(current, merged(current));
  const state = ctx.pages.store.getState();
  const retained = Object.values(state.pageStates).flatMap((page) =>
    Object.values(page.resourceInstances).flatMap((instances) => instances.map((instance) => instance.resource)),
  );
  let location = state.location;
  while (location) {
    if (location.resource) retained.push(location.resource);
    location = location.parent;
  }
  if (retained.some(needsRefresh)) ctx.pages.refreshResource(resource);
  for (const placement of placements) {
    if (!needsRefresh(placement.resource!)) continue;
    const identity = placement.placementIdentity;
    const updated = {
      ...placement.resource,
      ...resource,
      metadata: { ...placement.resource?.metadata, ...resource.metadata },
    };
    if (identity?.kind === "mode") ctx.modePlacements.updatePlacement(identity, { resource: updated });
    if (identity?.kind === "shell") ctx.shellPlacements.updatePlacement(identity, { resource: updated });
  }
};

export const watchExtensionPlacementResources = (ctx: WorkbenchModuleContext, input: PlacementResourceSyncInput) => {
  const referenceKey = ctx.pages.resourceReferenceKey;
  const pending = new Map<string, AbortController>();
  let identities = new Set<string>();
  const resources = () => {
    const result = Object.values(ctx.layout.getLayout().regions)
      .flatMap((region) => region.widgets)
      .flatMap((placement) => (placement.resource ? [placement.resource] : []));
    let location = ctx.pages.store.getState().location;
    while (location) {
      if (location.resource) result.push(location.resource);
      location = location.parent;
    }
    // The primary watcher owns refreshes as soon as a placement becomes the page resource.
    const primary = ctx.getPrimaryResource();
    const primaryKey = primary ? referenceKey(primary) : undefined;
    return result.filter((resource) => referenceKey(resource) !== primaryKey);
  };
  const applyResource = (resource: ResourceRef, result: unknown) => {
    if (result === null) {
      ctx.resources.removed(resource);
      return;
    }
    const value = toDashboardExtensionResource(result, input.projectId, input.metadata.resourceKinds);
    if (!value) return;
    const updated = {
      ...resource,
      ...value,
      extensionId: value.extensionId ?? resource.extensionId,
      projectId: value.projectId ?? resource.projectId,
      metadata: { ...resource.metadata, ...value.metadata },
    };
    const key = referenceKey(resource);
    if (referenceKey(updated) !== key) return;
    refreshWorkbenchResource(ctx, updated);
  };
  const resolve = async (resource: ResourceRef) => {
    resource = canonicalDashboardResource(resource, input.projectId, input.metadata.resourceKinds);
    const provider = input.metadata.resourcePresentations?.find(
      (provider) =>
        provider.resourceKind.id === resource.type && provider.resourceKind.extensionId === resource.extensionId,
    );
    const kind = input.metadata.resourceKinds.find(
      (kind) => kind.localId === resource.type && kind.extensionId === resource.extensionId,
    );
    const command = provider?.resolveCommand ?? kind?.resolveCommand ?? kind?.resolveManyCommand;
    if (!command) return;
    const key = referenceKey(resource);
    pending.get(key)?.abort();
    const request = new AbortController();
    pending.set(key, request);
    try {
      const response = await input.executeCommand(
        input.projectId,
        command,
        resourceResolutionRequest(input.projectId, resource, !provider && !kind?.resolveCommand),
        request.signal,
      );
      if (request.signal.aborted || !resources().some((candidate) => referenceKey(candidate) === key)) return;
      if (response.outcome.status !== "success")
        throw new Error(response.outcome.reason ?? "Resource resolver failed.");
      applyResource(
        resource,
        resolvedPlacementResource(response.outcome.value, resource, !provider && !kind?.resolveCommand),
      );
    } catch (error) {
      if (!request.signal.aborted) console.warn(`Could not refresh resource ${key}`, error);
    } finally {
      if (pending.get(key) === request) pending.delete(key);
    }
  };
  const sync = () => {
    const current = new Map(resources().map((resource) => [referenceKey(resource), resource]));
    for (const [key, request] of pending)
      if (!current.has(key)) {
        request.abort();
        pending.delete(key);
      }
    const added = [...current].filter(([key]) => !identities.has(key));
    identities = new Set(current.keys());
    for (const [, resource] of added) void resolve(resource);
  };
  sync();
  const unsubscribeLayout = ctx.layout.store.subscribe(sync);
  const unsubscribePages = ctx.pages.store.subscribe(sync);
  const primarySubscription = ctx.onDidChangePrimaryResource(sync);
  const unsubscribeEvents = subscribeToExtensionEventFeed((event) => {
    if (event.projectId !== input.projectId) return;
    for (const resource of new Map(resources().map((resource) => [referenceKey(resource), resource])).values()) {
      const current = canonicalDashboardResource(resource, input.projectId, input.metadata.resourceKinds);
      const provider = input.metadata.resourcePresentations?.find(
        (provider) =>
          provider.resourceKind.id === current.type && provider.resourceKind.extensionId === current.extensionId,
      );
      if (
        provider?.refreshEvents.includes(event.id) ||
        (current.extensionId && isResourceRefreshEvent(event.id, provider?.extensionId ?? current.extensionId))
      )
        void resolve(resource);
    }
  });
  const unsubscribeReset = subscribeToExtensionEventReset((event) => {
    for (const resource of new Map(resources().map((resource) => [referenceKey(resource), resource])).values()) {
      const current = canonicalDashboardResource(resource, input.projectId, input.metadata.resourceKinds);
      const provider = input.metadata.resourcePresentations?.find(
        (provider) =>
          provider.resourceKind.id === current.type && provider.resourceKind.extensionId === current.extensionId,
      );
      if (
        matchesQueryDependency(event, {
          projectId: input.projectId,
          extensionId: provider?.extensionId ?? current.extensionId,
        })
      )
        void resolve(resource);
    }
  });
  return {
    dispose() {
      unsubscribeLayout();
      unsubscribePages();
      primarySubscription.dispose();
      unsubscribeEvents();
      unsubscribeReset();
      for (const request of pending.values()) request.abort();
    },
  };
};
