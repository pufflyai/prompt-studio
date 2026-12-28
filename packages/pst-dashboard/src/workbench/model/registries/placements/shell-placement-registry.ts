import type { PageOpenIntent, PlacementIdentity } from "@pstdio/sdk/extensions";
import type { Disposable } from "../../shared/disposable";
import { createPlacement } from "../layout/layout-operations";
import type {
  PanelLocation,
  RegisteredWidgetContribution,
  WorkbenchLayout,
  WorkbenchRegion,
  WorkbenchWidgetPlacement,
  WorkbenchWidgetRole,
} from "../layout/layout-types";
import type { PlacementDestination, ResolvedOwnedPlacement } from "../layout/placement-reconciliation";
import type { ResourceRef } from "../resources/resource-registry";
import type { WorkbenchViewMenuRegistry } from "../view-menus/view-menu-registry";
import { registerWorkbenchViewPlacement } from "../views/view-placement";
import type { WorkbenchViewRegistry } from "../views/view-registry";
import {
  clearOwnedPlacementState,
  closeOwnedPlacementInstance,
  createOwnedPlacementState,
  isStaticPlacementOpen,
  placementItemForRegion,
  placementItemViewId,
  staticPlacementClosable,
  updateResourcePlacementInstance,
} from "./owned-placement-lifecycle";
import {
  type OwnedPlacementLocationContext,
  type OwnedPlacementPreparation,
  prepareOwnedPlacement,
  setOwnedPlacementPreparation,
} from "./owned-placement-preparation";
import { restoreOwnedPlacementState } from "./owned-placement-restoration";
import { createPlacementObservation } from "./placement-observation";
import { validateShellPlacement, type WorkbenchShellPlacementContribution } from "./shell-placement-declarations";

export type { WorkbenchShellPlacementContribution } from "./shell-placement-declarations";
export interface OpenWorkbenchShellPlacementInput {
  placementId: string;
  /** Explicit destination for this open. Omit to keep an existing tab's placement. */
  region?: WorkbenchRegion;
  resource?: ResourceRef;
  open?: PageOpenIntent;
  title?: string;
  relatedSource?: string;
  location?: PanelLocation;
  /** Leave the current tab and global focus selected when opening in the background. */
  activate?: boolean;
}
export interface WorkbenchShellPlacementRegistry {
  registerPlacement(placement: WorkbenchShellPlacementContribution): Disposable;
  getPlacement(placementId: string): WorkbenchShellPlacementContribution | undefined;
  listPlacements(): WorkbenchShellPlacementContribution[];
  openPlacement(input: OpenWorkbenchShellPlacementInput): PlacementIdentity;
  updatePlacement(
    identity: PlacementIdentity,
    input: {
      resource?: ResourceRef;
      title?: string;
      open?: PageOpenIntent;
      location?: PanelLocation;
      viewTab?: string;
    },
  ): void;
  closePlacement(identity: PlacementIdentity): void;
  resolvePlacements(
    context?: OwnedPlacementLocationContext,
  ): readonly ResolvedOwnedPlacement<WorkbenchWidgetPlacement>[];
  onDidChange(listener: () => void): Disposable;
  dispose?(): void;
}
export const shellPlacementContributionId = (placementId: string) =>
  `workbench.shell-placement.${encodeURIComponent(placementId)}`;
const identityFor = (placementId: string, instanceKey: string): PlacementIdentity => ({
  kind: "shell",
  placementId,
  instanceKey,
});
const shellInstanceId = (placementId: string, instanceKey: string) =>
  `workbench.shell.${encodeURIComponent(placementId)}.${encodeURIComponent(instanceKey)}`;

const roleForRegion = (region: WorkbenchRegion): WorkbenchWidgetRole => {
  if (region === "main") return "location";
  if (region === "secondary" || region === "side") return "sub-panel";
  return "content";
};
const tabState = (open: PageOpenIntent | undefined) => {
  if (open === "pin") return { pinned: true, tabRetention: "persistent" as const };
  if (open === "preview") return { pinned: false, tabRetention: "preview" as const };
  return {};
};
interface CreateWorkbenchShellPlacementRegistryInput {
  views: WorkbenchViewRegistry;
  resourceReferenceKey?(resource: ResourceRef): string;
  authorizeResourceReopen?(resource: ResourceRef): ResourceRef;
  viewMenus?: WorkbenchViewMenuRegistry;
  validateOpen?(
    identity: PlacementIdentity,
    region: WorkbenchRegion,
    options: { reveal: boolean; resource?: ResourceRef; requestedRegion?: WorkbenchRegion },
  ): void;
  getPanel(panelId: string): RegisteredWidgetContribution | undefined;
  registerPanel: Parameters<typeof registerWorkbenchViewPlacement>[0];
  activatePanel(instanceId: string): unknown;
  getLayout(): WorkbenchLayout;
  getScope?(): string | undefined;
  getContext?(): OwnedPlacementLocationContext | undefined;
  isChangingPage?(): boolean;
  resolveScope?(context: OwnedPlacementLocationContext): string | undefined;
  loadLayout?(context: OwnedPlacementLocationContext): WorkbenchLayout | undefined;
  enteredWithPersistedLayout(): boolean;
  onDidChangePersistenceScope(listener: () => void): Disposable;
}

const restoreShellPlacement = (
  input: CreateWorkbenchShellPlacementRegistryInput,
  state: ReturnType<typeof createOwnedPlacementState>,
  placement: WorkbenchShellPlacementContribution,
) => {
  if (!input.enteredWithPersistedLayout()) {
    clearOwnedPlacementState(state, placement.id);
    return state;
  }
  return restoreOwnedPlacementState({
    state,
    declarations: [placement],
    saved: Object.values(input.getLayout().regions).flatMap((region) => region.widgets),
    owns: (identity) => identity.kind === "shell",
  });
};

export const createWorkbenchShellPlacementRegistry = (
  input: CreateWorkbenchShellPlacementRegistryInput,
): WorkbenchShellPlacementRegistry => {
  const placements = new Map<string, WorkbenchShellPlacementContribution>();
  let state = createOwnedPlacementState();
  const observation = createPlacementObservation("workbench.shellPlacements");
  const label = "Shell placement";
  let runtime: ((destination?: PlacementDestination) => void) | undefined;
  const emitChange = (destination?: PlacementDestination) => {
    if (!observation.active) return;
    runtime?.(destination);
    observation.publish();
  };
  // A restored layout snapshot is the user's saved choice: placements present in
  // it are open, optional placements missing from it are closed. A scope without
  // a snapshot starts from each placement's declared presence.
  const restorePlacement = (placement: WorkbenchShellPlacementContribution) => {
    state = restoreShellPlacement(input, state, placement);
  };
  observation.own(
    input.onDidChangePersistenceScope(() => {
      if (!observation.active || input.isChangingPage?.()) return;
      for (const placement of placements.values()) restorePlacement(placement);
      emitChange();
    }).dispose,
  );
  const resolve = (
    placement: WorkbenchShellPlacementContribution,
    instanceKey: string,
    resource?: ResourceRef,
    open?: PageOpenIntent,
    title?: string,
    relatedSource?: string,
    location?: PanelLocation,
  ): ResolvedOwnedPlacement<WorkbenchWidgetPlacement> => {
    const panel = input.getPanel(shellPlacementContributionId(placement.id));
    if (!panel) throw new Error(`Workbench shell placement is not registered: ${placement.id}`);
    const identity = identityFor(placement.id, instanceKey);
    return {
      identity,
      region: placement.region,
      order: placement.order ?? 0,
      value: {
        ...createPlacement(shellInstanceId(placement.id, instanceKey), panel, {
          viewId: placementItemViewId(placement.item),
          role: roleForRegion(placement.region),
          closable: staticPlacementClosable(placement.item),
          ...(resource ? { resource } : {}),
          ...(title ? { title } : {}),
          ...tabState(open),
        }),
        ...(relatedSource ? { relatedSource } : {}),
        section: location?.section,
        position: location?.position,
        pageContext: location?.pageContext,
        viewTab: location?.viewTab,
      },
    };
  };
  const preparation: OwnedPlacementPreparation = {
    connectRuntime(listener) {
      runtime = listener;
      return observation.own(() => {
        if (runtime === listener) runtime = undefined;
      });
    },
    getState: () => state,
    restore(context, current = state, previousContext) {
      if (input.getContext) {
        const previous = previousContext ?? input.getContext();
        if (previous?.modeId === context.modeId && previous?.projectId === context.projectId) return current;
        const saved = input.loadLayout?.(context);
        if (!saved) return createOwnedPlacementState();
        return restoreOwnedPlacementState({
          state: createOwnedPlacementState(),
          declarations: [...placements.values()],
          saved: Object.values(saved.regions).flatMap((region) => region.widgets),
          owns: (identity) => identity.kind === "shell",
        });
      }
      if (!input.resolveScope) return current;
      const scope = input.resolveScope(context);
      const previousScope = previousContext ? input.resolveScope(previousContext) : input.getScope?.();
      if (scope === previousScope) return current;
      if (scope === input.getScope?.()) return state;
      const layout = input.loadLayout?.(context);
      if (!layout) return createOwnedPlacementState();
      return restoreOwnedPlacementState({
        state: createOwnedPlacementState(),
        declarations: [...placements.values()],
        saved: Object.values(layout.regions).flatMap((region) => region.widgets),
        owns: (identity) => identity.kind === "shell",
      });
    },
    adopt(_modeId, saved, current = state) {
      return restoreOwnedPlacementState({
        state: current,
        declarations: [...placements.values()],
        saved,
        owns: (identity) => identity.kind === "shell",
      });
    },
    open(target, current = state) {
      const placement = placements.get(target.placementId);
      if (!placement) throw new Error(`Unknown shell placement: ${target.placementId}`);
      return prepareOwnedPlacement({
        label,
        target,
        authorizeResourceReopen: input.authorizeResourceReopen,
        item: placement.item,
        current,
        keyOfResource: input.resourceReferenceKey,
        identityFor: (instanceKey) => identityFor(placement.id, instanceKey),
      });
    },
    apply: (next) => {
      state = next;
    },
    publish: emitChange,
    notify: observation.publish,
    resolve(_modeId, current = state) {
      return [...placements.values()].flatMap((placement) => {
        if (placement.item.kind === "view") {
          return isStaticPlacementOpen(placement.item, current, placement.id) ? [resolve(placement, "default")] : [];
        }
        return (current.resourceInstances.get(placement.id) ?? []).map((instance) =>
          resolve(
            placement,
            instance.instanceKey,
            instance.resource,
            instance.open,
            instance.title,
            instance.relatedSource,
            instance,
          ),
        );
      });
    },
  };
  const registry: WorkbenchShellPlacementRegistry = {
    registerPlacement(placement) {
      observation.assertActive();
      validateShellPlacement(placement, placements, input.views);
      const registered = { ...placement, item: placementItemForRegion(placement.item, placement.region) };
      const panel = registerWorkbenchViewPlacement(
        input.registerPanel,
        input.views,
        {
          ...registered,
          id: shellPlacementContributionId(registered.id),
          viewId: placementItemViewId(registered.item),
          role: roleForRegion(registered.region),
          singleton: registered.item.kind === "view",
          closable: staticPlacementClosable(registered.item),
        },
        input.viewMenus,
      );
      placements.set(registered.id, registered);
      if (input.enteredWithPersistedLayout()) restorePlacement(registered);
      emitChange();
      return observation.own(() => {
        if (placements.get(registered.id) !== registered) return;
        placements.delete(registered.id);
        clearOwnedPlacementState(state, registered.id);
        panel.dispose();
        emitChange();
      });
    },
    getPlacement: (placementId) => placements.get(placementId),
    listPlacements: () => [...placements.values()].sort((left, right) => left.id.localeCompare(right.id)),
    openPlacement(target) {
      observation.assertActive();
      const prepared = preparation.open(target);
      input.validateOpen?.(prepared.identity, target.region ?? placements.get(target.placementId)!.region, {
        reveal: !target.relatedSource,
        resource: target.resource,
        requestedRegion: target.region,
      });
      preparation.apply(prepared.state);
      preparation.publish(target.region ? { identity: prepared.identity, region: target.region } : undefined);
      if (target.activate !== false)
        input.activatePanel(shellInstanceId(target.placementId, prepared.identity.instanceKey));
      return prepared.identity;
    },

    closePlacement(identity) {
      if (identity.kind !== "shell") throw new Error("Shell placement registry closes only shell-owned placements");
      const placement = placements.get(identity.placementId);
      if (!placement) return;
      const changed = closeOwnedPlacementInstance({
        label,
        id: placement.id,
        item: placement.item,
        state,
        instanceKey: identity.instanceKey,
      });
      if (changed) emitChange();
    },
    updatePlacement(identity, update) {
      if (identity.kind !== "shell") throw new Error("Shell placement registry updates only shell-owned placements");
      const placement = placements.get(identity.placementId);
      if (!placement) return;
      updateResourcePlacementInstance({
        label,
        id: placement.id,
        item: placement.item,
        state,
        instanceKey: identity.instanceKey,
        keyOfResource: input.resourceReferenceKey,
        ...update,
      });
      emitChange();
    },
    resolvePlacements: (context) => preparation.resolve(undefined, context ? preparation.restore!(context) : state),
    onDidChange: observation.subscribe,
    dispose: observation.dispose,
  };
  setOwnedPlacementPreparation(registry, preparation);
  return registry;
};
