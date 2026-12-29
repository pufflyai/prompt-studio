import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchCore } from "../../workbench-core-types";

export const createPlacementPinController =
  (resolveCore: () => WorkbenchCore) =>
  (identity: PlacementIdentity, pinned = true) => {
    const core = resolveCore();
    if (identity.kind === "page") throw new Error("Page content has no tab retention");
    const key = placementIdentityKey(identity);
    const placement = Object.values(core.layout.getLayout().regions)
      .flatMap((region) => region.widgets)
      .find((item) => item.placementIdentity && placementIdentityKey(item.placementIdentity) === key);
    if (!placement) throw new Error(`Placement is not open: ${key}`);
    const open = pinned ? "pin" : "preview";
    if ((placement.tabRetention === "persistent") === pinned) return;
    if (!placement.resource) {
      core.layout.updatePanel(placement.widgetId, { pinned, strategy: { kind: pinned ? "persistent" : "preview" } });
      return;
    }
    if (identity.kind === "mode") core.modePlacements.updatePlacement(identity, { open });
    else core.shellPlacements.updatePlacement(identity, { open });
  };
