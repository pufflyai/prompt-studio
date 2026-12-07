import type { PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { observeWorkbenchStoreTransitions } from "../../shared/store/workbench-store";
import type { WorkbenchCore } from "../../workbench-core-types";
import { viewerResourceKey } from "./displayed-viewers";

interface CaptureSource {
  resource?: ResourceRef;
  isRetained?(): boolean;
  isResourceCurrent?(): boolean;
}

interface CaptureLease {
  readonly generation: number;
  identity: PlacementIdentity;
  projectId?: string;
  resourceKey?: string;
  current: boolean;
  parked: boolean;
  isRetained?: CaptureSource["isRetained"];
  isResourceCurrent?: CaptureSource["isResourceCurrent"];
}

export const createViewerCaptures = (
  resolveCore: () => WorkbenchCore,
  resolveSource: (core: WorkbenchCore, identity: PlacementIdentity) => CaptureSource | undefined,
) => {
  const leases = new Map<string, CaptureLease>();
  let nextGeneration = 0;
  const subscriptions: (() => void)[] = [];
  const reconcile = () => {
    const core = resolveCore();
    for (const [key, lease] of leases) {
      const sameProject = lease.projectId === core.pages.store.getState().projectId;
      const retained = !lease.parked || lease.isRetained?.() === true;
      const source = sameProject && retained && resolveSource(core, lease.identity);
      if (source) {
        const resourceKey = source.resource && viewerResourceKey(core, source.resource, lease.identity);
        const next = { parked: false, isRetained: source.isRetained };
        if (lease.resourceKey === resourceKey) Object.assign(lease, next);
        else {
          // Resource switches renew command authority within the same open viewer.
          lease.current = false;
          leases.set(key, {
            ...lease,
            ...next,
            resourceKey,
            current: true,
            isResourceCurrent: source.isResourceCurrent,
          });
        }
        continue;
      }
      if (sameProject && lease.isResourceCurrent?.() !== false && lease.isRetained?.()) {
        lease.parked = true;
        continue;
      }
      lease.current = false;
      leases.delete(key);
    }
  };
  return {
    capture(identity: PlacementIdentity) {
      const core = resolveCore();
      const source = resolveSource(core, identity);
      const key = placementIdentityKey(identity);
      let lease = leases.get(key);
      if (!source && !lease?.isRetained?.()) return undefined;
      if (!subscriptions.length) {
        const removal = core.resources.onDidRemove(reconcile);
        subscriptions.push(
          () => removal.dispose(),
          observeWorkbenchStoreTransitions(core.layout.store, reconcile),
          observeWorkbenchStoreTransitions(core.pages.store, reconcile),
        );
      }
      if (!lease && source) {
        lease = {
          generation: ++nextGeneration,
          identity,
          projectId: core.pages.store.getState().projectId,
          resourceKey: source.resource ? viewerResourceKey(core, source.resource, identity) : undefined,
          current: true,
          parked: false,
          isRetained: source.isRetained,
          isResourceCurrent: source.isResourceCurrent,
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
      for (const lease of leases.values()) lease.current = false;
      leases.clear();
      for (const unsubscribe of subscriptions) unsubscribe();
      subscriptions.length = 0;
    },
  };
};
