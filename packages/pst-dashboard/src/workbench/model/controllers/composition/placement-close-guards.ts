import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { PlacementViewerInvocation } from "../resource-viewers/viewer-captures";

interface CloseGuard {
  getPlacementIdentity: () => PlacementIdentity | undefined;
  current: () => boolean;
  prepare: () => Promise<void>;
}
const owners = new WeakMap<WorkbenchCore["viewers"], Set<CloseGuard>>();

/** A placement stays mounted while its public editor sessions finish ordinary close. */
export const registerPlacementCloseGuard = (
  workbench: Pick<WorkbenchCore, "viewers">,
  placement: PlacementIdentity | PlacementViewerInvocation,
  prepare: () => Promise<void>,
  hasWork?: () => boolean,
) => {
  let guards = owners.get(workbench.viewers);
  if (!guards) {
    guards = new Set();
    owners.set(workbench.viewers, guards);
  }
  const invocation = "getPlacementIdentity" in placement ? placement : workbench.viewers.captureContext(placement);
  const guard = {
    prepare,
    getPlacementIdentity: "getPlacementIdentity" in placement ? placement.getPlacementIdentity : () => placement,
    current: () => invocation.isViewerCurrent?.() !== false && (hasWork?.() ?? true),
  };
  guards.add(guard);
  return () => {
    guards.delete(guard);
    if (!guards.size && owners.get(workbench.viewers) === guards) owners.delete(workbench.viewers);
  };
};

const currentPlacementGuards = (workbench: WorkbenchCore, identity: PlacementIdentity) => {
  const key = placementIdentityKey(identity);
  return [...(owners.get(workbench.viewers) ?? [])].filter((guard) => {
    const placement = guard.getPlacementIdentity();
    return placement && placementIdentityKey(placement) === key && guard.current();
  });
};

export const isCurrentClosingPlacement = (invocation: PlacementViewerInvocation, identity: PlacementIdentity) => {
  const current = invocation.getPlacementIdentity();
  return invocation.isViewerCurrent() && current && placementIdentityKey(current) === placementIdentityKey(identity);
};

export const preparePlacementClose = (
  workbench: WorkbenchCore,
  identity: PlacementIdentity,
  invocation: PlacementViewerInvocation,
) => {
  const current = currentPlacementGuards(workbench, identity);
  if (!current.length) return;
  return (async () => {
    const prepared = new Set<CloseGuard>();
    let pending = current;
    while (pending.length) {
      await Promise.all(pending.map((guard) => guard.prepare()));
      if (!isCurrentClosingPlacement(invocation, identity)) return;
      for (const guard of pending) prepared.add(guard);
      pending = currentPlacementGuards(workbench, identity).filter((guard) => !prepared.has(guard));
    }
  })();
};
