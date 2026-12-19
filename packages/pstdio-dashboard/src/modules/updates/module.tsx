import i18n from "@/i18n/config";
import type { Disposable, WorkbenchModuleContribution } from "@/workbench/public/index";
import { UpdateChannelPanel } from "./components/update-channel-panel";
import { hasUpdateChannelBridge } from "./update-channel-bridge";

const SETTINGS_PANEL_ID = "update-channel";
const SETTINGS_VIEW_ID = "dashboard.settings.update-channel";

// The device-local Update channel setting. It appears only in desktop
// builds that can switch channel, which the desktop reports asynchronously.
export const createUpdatesModule = (
  bridge: unknown = (globalThis as { promptStudioDesktop?: unknown }).promptStudioDesktop,
) =>
  ({
    id: "dashboard.updates",
    activate(ctx) {
      if (!hasUpdateChannelBridge(bridge)) return undefined;

      let disposed = false;
      let registered: Disposable[] = [];
      void bridge
        .getUpdateChannel()
        .then((channel) => {
          if (disposed || channel === null) return;
          registered = [
            ctx.views.registerView({
              id: SETTINGS_VIEW_ID,
              get title() {
                return i18n.t("updates.title", { ns: "settings" });
              },
              body: { kind: "react", render: () => <UpdateChannelPanel bridge={bridge} /> },
            }),
            ctx.settings.registerPanel({
              kind: "view",
              id: SETTINGS_PANEL_ID,
              get title() {
                return i18n.t("updates.title", { ns: "settings" });
              },
              section: "workbench",
              scope: "global",
              order: 30,
              icon: "CloudDownload",
              viewId: SETTINGS_VIEW_ID,
            }),
          ];
        })
        // Without a known channel there is nothing to choose, so the panel stays hidden.
        .catch(() => {});

      return {
        dispose: () => {
          disposed = true;
          for (const disposable of registered) disposable.dispose();
        },
      };
    },
  }) satisfies WorkbenchModuleContribution;
