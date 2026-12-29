import type { ResourceRef } from "@pstdio/sdk/extensions";
import type { WorkbenchPanelInstance } from "../../registries/layout/layout-model";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { observeWorkbenchStoreTransitions } from "../../shared/store/workbench-store";
import type { WorkbenchCore } from "../../workbench-core-types";
import { viewerResourceKey } from "./displayed-viewers";
import { captureViewerHost, hasViewerHost, type ViewerHost } from "./viewer-host-continuity";
import { currentViewerSource } from "./viewer-source";

// A retained widget may be rebound to the same path on another device.
export const viewerBindingKey = (core: WorkbenchCore, resource?: ResourceRef, identity?: PlacementIdentity) => {
  if (!resource) return undefined;
  const key = identity ? viewerResourceKey(core, resource, identity) : core.pages.resourceReferenceKey(resource);
  return resource.device ? JSON.stringify([key, resource.device.ownerId, resource.device.id]) : key;
};

interface CaptureSource {
  resource?: ResourceRef;
  owner?: { placement: string; key: string };
  isRetained?(): boolean;
  isResourceCurrent?(): boolean;
  mayPark?(): boolean;
  resourceReopened?: boolean;
}

interface CaptureLease {
  readonly generation: number;
  identity: PlacementIdentity;
  host?: ViewerHost;
  projectId?: string;
  resourceKey?: string;
  owner?: CaptureSource["owner"];
  current: boolean;
  parked: boolean;
  isRetained?: CaptureSource["isRetained"];
  isResourceCurrent?: CaptureSource["isResourceCurrent"];
  mayPark?: CaptureSource["mayPark"];
}

export const createViewerCaptures = (
  resolveCore: () => WorkbenchCore,
  resolveSource: (core: WorkbenchCore, identity: PlacementIdentity, host?: ViewerHost) => CaptureSource | undefined,
) => {
  const leases = new Map<string, CaptureLease>();
  let nextGeneration = 0;
  let projectScope: { projectId: string | undefined } | undefined;
  const subscriptions: (() => void)[] = [];
  const updateOpenLease = (core: WorkbenchCore, key: string, lease: CaptureLease, source: CaptureSource) => {
    const resourceKey = source.resource && viewerBindingKey(core, source.resource, lease.identity);
    const next = { parked: false, owner: source.owner, isRetained: source.isRetained, mayPark: source.mayPark };
    const reopened = lease.isResourceCurrent?.() === false && source.resourceReopened === true;
    const ownerChanged =
      lease.owner &&
      source.owner &&
      lease.owner.placement === source.owner.placement &&
      lease.owner.key !== source.owner.key;
    if (lease.resourceKey === resourceKey && !reopened && !ownerChanged) {
      Object.assign(lease, next);
      return;
    }
    // Resource and contextual owner switches can reuse the same browser frame.
    lease.current = false;
    leases.set(key, {
      ...lease,
      ...next,
      resourceKey,
      current: true,
      generation: reopened ? ++nextGeneration : lease.generation,
      isResourceCurrent: source.isResourceCurrent,
    });
  };
  const reconcile = () => {
    const core = resolveCore();
    const { projectId } = core.pages.store.getState();
    if (projectScope && projectScope.projectId !== projectId) projectScope = { projectId };
    for (const [key, lease] of leases) {
      const sameProject = lease.projectId === projectId;
      const retained = !lease.parked || lease.isRetained?.() === true;
      const source = sameProject && retained && resolveSource(core, lease.identity, lease.host);
      if (source) {
        updateOpenLease(core, key, lease, source);
        continue;
      }
      if (
        sameProject &&
        lease.isResourceCurrent?.() !== false &&
        (lease.parked || lease.mayPark?.() !== false) &&
        lease.isRetained?.()
      ) {
        lease.parked = true;
        continue;
      }
      lease.current = false;
      leases.delete(key);
    }
  };
  const watch = (core: WorkbenchCore) => {
    if (subscriptions.length) return;
    const removal = core.resources.onDidRemove(reconcile);
    subscriptions.push(
      () => removal.dispose(),
      observeWorkbenchStoreTransitions(core.layout.store, reconcile),
      observeWorkbenchStoreTransitions(core.pages.store, reconcile),
    );
  };
  return {
    captureProject() {
      const core = resolveCore();
      projectScope ??= { projectId: core.pages.store.getState().projectId };
      watch(core);
      const captured = projectScope;
      return () => captured === projectScope;
    },
    capture(identity: PlacementIdentity, host?: ViewerHost) {
      const core = resolveCore();
      const source = resolveSource(core, identity, host);
      const key = host?.key ?? placementIdentityKey(identity);
      let lease = leases.get(key);
      if (!source && !lease?.isRetained?.()) return undefined;
      watch(core);
      if (!lease && source) {
        lease = {
          generation: ++nextGeneration,
          identity,
          host,
          projectId: core.pages.store.getState().projectId,
          resourceKey: source.resource ? viewerBindingKey(core, source.resource, identity) : undefined,
          owner: source.owner,
          current: true,
          parked: false,
          isRetained: source.isRetained,
          isResourceCurrent: source.isResourceCurrent,
          mayPark: source.mayPark,
        };
        leases.set(key, lease);
      }
      const captured = lease;
      return (
        captured && {
          generation: captured.generation,
          isParked: () => captured.parked,
          isCurrent: () =>
            captured.current &&
            captured.isResourceCurrent?.() !== false &&
            (!captured.parked || captured.isRetained?.() === true),
        }
      );
    },
    dispose() {
      projectScope = undefined;
      for (const lease of leases.values()) lease.current = false;
      leases.clear();
      for (const unsubscribe of subscriptions) unsubscribe();
      subscriptions.length = 0;
    },
  };
};

type Capture = ReturnType<typeof createViewerCaptures>["capture"];

export const captureViewerInvocation = (
  core: WorkbenchCore,
  capture: Capture,
  identity?: PlacementIdentity,
  host?: ViewerHost,
) => {
  const lease = identity && capture(identity, host);
  return {
    viewer: identity,
    projectId: core.pages.store.getState().projectId,
    removalVersion: core.resources.getRemovalVersion(),
    ...(identity ? { isViewerCurrent: lease?.isCurrent ?? (() => false), isViewerParked: lease?.isParked } : {}),
  };
};

/** A mounted editor follows its host when the same slot is reused for another resource. */
export const capturePlacementViewerInvocation = (
  core: WorkbenchCore,
  capture: Capture,
  placement: Pick<WorkbenchPanelInstance, "instanceId" | "placementIdentity">,
) => {
  const host = captureViewerHost(core, placement.instanceId);
  const identity = placement.placementIdentity;
  const context = captureViewerInvocation(core, capture, identity, host);
  return {
    ...context,
    isViewerCurrent: () => hasViewerHost(core, host) && context.isViewerCurrent?.() !== false,
    getPlacementIdentity: () =>
      identity && (currentViewerSource(core, identity, host)?.identity ?? host.placementIdentity ?? identity),
  };
};

export type PlacementViewerInvocation = ReturnType<typeof capturePlacementViewerInvocation>;
