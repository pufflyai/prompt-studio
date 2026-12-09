import { useUiScope } from "@pstdio/ui";
import { useState } from "react";
import type { WorkbenchCore } from "../../model";
import { workbenchPageLocationsEqual } from "../../model/controllers/page-location/page-location-normalization";
import { getWorkbenchPageRegistryInternals } from "../../model/registries/pages/page-registry-internals";
import { getWorkbenchFocusTarget } from "../focus/focus-target";

export const useCommandDialogFocus = (workbench?: WorkbenchCore) => {
  const scope = useUiScope();
  const [origin] = useState(() => workbench?.pages.store.getState().location);
  return () => {
    const surface = scope?.root.current;
    if (!workbench || !surface || !workbench.activation.isActive()) return null;
    const { resources } = getWorkbenchPageRegistryInternals(workbench.pages);
    if (
      workbenchPageLocationsEqual(
        origin,
        workbench.pages.store.getState().location,
        resources,
        workbench.pages.listPages(),
      )
    )
      return null;
    // The trigger can survive navigation while becoming the new page's actions button.
    // Return to the destination instead; an unchanged page keeps the dialog's normal return target.
    const regionId = workbench.focus.getActiveRegion();
    const region = surface.querySelector<HTMLElement>(`[data-workbench-focus-region="${regionId}"]`);
    const instanceId =
      regionId === "main" ? workbench.pages.getContent()?.widgetId : workbench.layout.getLayout().activeWidgetId;
    const presentation = instanceId
      ? region?.querySelector<HTMLElement>(`[data-workbench-presentation="${CSS.escape(instanceId)}"]`)
      : null;
    return getWorkbenchFocusTarget(presentation ?? region) ?? region;
  };
};
