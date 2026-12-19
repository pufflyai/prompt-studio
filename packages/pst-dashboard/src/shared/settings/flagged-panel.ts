import type { FeatureFlags } from "pstdio-api-contracts";
import { getRuntimeCollections } from "@/lib/sync/collections";
import type { Disposable, ViewSettingsPanel, WorkbenchModuleContext } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_WIDGET_ID } from "@/workbench/public/react";
import { readConfirmedSettings } from "./synced-settings";

export const registerFlaggedPanel = (
  ctx: WorkbenchModuleContext,
  panel: ViewSettingsPanel,
  flags: readonly (keyof FeatureFlags)[],
  owner = getRuntimeCollections(),
) => {
  let registration: Disposable | undefined;
  const sync = () => {
    const settings = readConfirmedSettings(owner);
    if (flags.every((flag) => settings?.[flag] === true)) {
      registration ??= ctx.settings.registerPanel(panel);
    } else if (registration) {
      registration.dispose();
      registration = undefined;
      for (const widget of ctx.layout.getLayout().regions.overlay.widgets) {
        if (widget.viewId === WORKBENCH_SETTINGS_WIDGET_ID && widget.resource?.metadata?.panelId === panel.id)
          ctx.overlays.closeOverlay(widget.widgetId);
      }
    }
  };
  sync();
  const unsubscribe = owner.subscribeCollections((change) => {
    if (!change || change.table === "settings") sync();
  });
  return {
    dispose() {
      unsubscribe();
      registration?.dispose();
    },
  };
};
