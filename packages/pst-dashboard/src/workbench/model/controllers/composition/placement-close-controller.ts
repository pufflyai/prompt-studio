import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchCore } from "../../workbench-core-types";
import { isCurrentClosingPlacement, preparePlacementClose } from "./placement-close-guards";
import { rememberClosedTab } from "./reopen-tab";

export const createPlacementCloseController = (resolveCore: () => WorkbenchCore) => (identity: PlacementIdentity) => {
  const core = resolveCore();
  if (identity.kind === "page") throw new Error("Page content closes through navigation");
  const key = placementIdentityKey(identity);
  const placement = Object.values(core.layout.getLayout().regions)
    .flatMap((region) => region.widgets)
    .find((item) => item.placementIdentity && placementIdentityKey(item.placementIdentity) === key);
  if (!placement) throw new Error(`Placement is not open: ${key}`);
  if (!placement.closable) throw new Error(`Placement is fixed and cannot close: ${key}`);
  const projectId = core.pages.store.getState().projectId;
  const region = ["main", "side", "secondary"].find((region) =>
    core.layout.getLayout().regions[region as "main"].widgets.includes(placement),
  ) as "main" | "side" | "secondary" | undefined;
  const remove = () => {
    if (identity.kind === "mode") core.modePlacements.closePlacement(identity);
    else core.shellPlacements.closePlacement(identity);
  };
  const completeClose = () => {
    remove();
    if (region)
      rememberClosedTab(core, {
        placement,
        region,
        projectId,
        removalVersion: core.resources.getRemovalVersion(),
      });
  };
  const invocation = core.viewers.capturePlacementContext({
    instanceId: placement.widgetId,
    placementIdentity: identity,
  });
  const prepared = preparePlacementClose(core, identity, invocation);
  if (prepared)
    return prepared.then(() => {
      if (!isCurrentClosingPlacement(invocation, identity)) return;
      completeClose();
    });
  return completeClose();
};
