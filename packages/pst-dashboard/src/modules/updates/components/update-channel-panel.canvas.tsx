import { frame, variants } from "../../../workbench/public/canvas";
import * as DesktopUpgradeExamples from "./desktop-upgrade.examples";
import * as UpdateChannelPanelExamples from "./update-channel-panel.examples";

export default { title: "Product/Settings/Updates" };

export const SettingsNavigation = {
  name: "Settings navigation",
  fullscreen: true,
  ...frame(UpdateChannelPanelExamples.default, UpdateChannelPanelExamples.SettingsNavigation),
};

export const Stable = {
  name: "Update channel",
  ...variants(UpdateChannelPanelExamples.default, {
    Stable: UpdateChannelPanelExamples.Stable,
    Nightly: UpdateChannelPanelExamples.Nightly,
    Loading: UpdateChannelPanelExamples.Loading,
    Saving: UpdateChannelPanelExamples.Saving,
    "Save failure": UpdateChannelPanelExamples.SaveFailure,
  }),
};

export const UpgradeEntryPoints = {
  name: "Upgrade entry points",
  fullscreen: true,
  ...frame(DesktopUpgradeExamples.default, DesktopUpgradeExamples.UpgradeEntryPoints),
};
