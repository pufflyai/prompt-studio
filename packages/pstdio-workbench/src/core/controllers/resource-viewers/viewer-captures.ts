import type { PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { observeWorkbenchStoreTransitions } from "../../shared/store/workbench-store";
import type { WorkbenchCore } from "../../workbench-core-types";
import { viewerResourceKey } from "./displayed-viewers";

interface CaptureLease {
  readonly generation: number;
  identity: PlacementIdentity;
  projectId?: string;
  resourceKey?: string;
  current: boolean;
}

export const createViewerCaptures = (
  resolveCore: () => WorkbenchCore,
  resolveSource: (core: WorkbenchCore, identity: PlacementIdentity) => { resource?: ResourceRef } | undefined,
) => {
  const leases = new Map<string, CaptureLease>();
  let nextGeneration = 0;
  const subscriptions: (() => void)[] = [];
  const reconcile = () => {
    const core = resolveCore();
    for (const [key, lease] of leases) {
      const source = resolveSource(core, lease.identity);
      const resourceKey = source?.resource ? viewerResourceKey(core, source.resource, lease.identity) : undefined;
      if (source && lease.projectId === core.pages.store.getState().projectId) {
        if (lease.resourceKey !== resourceKey) {
          // Resource switches renew command authority within the same open viewer.
          lease.current = false;
          leases.set(key, { ...lease, resourceKey, current: true });
        }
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
      if (!source) return undefined;
      if (!subscriptions.length) {
        subscriptions.push(
          observeWorkbenchStoreTransitions(core.layout.store, reconcile),
          observeWorkbenchStoreTransitions(core.pages.store, reconcile),
        );
      }
      const key = placementIdentityKey(identity);
      let lease = leases.get(key);
      if (!lease) {
        lease = {
          generation: ++nextGeneration,
          identity,
          projectId: core.pages.store.getState().projectId,
          resourceKey: source.resource ? viewerResourceKey(core, source.resource, identity) : undefined,
          current: true,
        };
        leases.set(key, lease);
      }
      const captured = lease;
      return { generation: captured.generation, isCurrent: () => captured.current };
    },
    dispose() {
      for (const lease of leases.values()) lease.current = false;
      leases.clear();
      for (const unsubscribe of subscriptions) unsubscribe();
      subscriptions.length = 0;
    },
  };
};
