import * as ExtensionConnectionSettingsExamples from "../../modules/extensions/components/extension-connection-settings.examples";
import * as ExtensionOauthConnectionControlsExamples from "../../modules/extensions/components/extension-oauth-connection-controls.examples";
import * as ExtensionSettingsFormExamples from "../../modules/extensions/components/extension-settings-form.examples";
import { frame, variants } from "../../workbench/canvases/example-frame";
import * as CatalogConnectionRecoveryExamples from "./catalog-connection-recovery.examples";
import * as ExtensionReloadBannerExamples from "./components/extension-reload-banner.examples";
import * as PausedExtensionViewExamples from "./components/paused-extension-view.examples";

export default { title: "Product/Settings/Extensions/Connections" };

export const InitialConnectionFailure = {
  name: "Reconnect the catalog",
  ...frame(CatalogConnectionRecoveryExamples.default, CatalogConnectionRecoveryExamples.InitialConnectionFailure),
};

export const Connections = {
  name: "Connections",
  ...frame(ExtensionConnectionSettingsExamples.default, ExtensionConnectionSettingsExamples.Connections),
};

export const BrowserSignIn = {
  name: "Browser sign in",
  ...frame(ExtensionOauthConnectionControlsExamples.default, ExtensionOauthConnectionControlsExamples.BrowserSignIn),
};

export const Loaded = {
  name: "Settings form",
  ...variants(ExtensionSettingsFormExamples.default, {
    Loaded: ExtensionSettingsFormExamples.Loaded,
    "Loading options": ExtensionSettingsFormExamples.LoadingOptions,
    "Options failed": ExtensionSettingsFormExamples.OptionsFailed,
    "Saved value not listed": ExtensionSettingsFormExamples.SavedValueNotListed,
    "No options": ExtensionSettingsFormExamples.NoOptions,
  }),
};

export const ReloadExtension = {
  name: "Reload an extension",
  ...frame(ExtensionReloadBannerExamples.default, ExtensionReloadBannerExamples.ReloadExtension),
};

export const Panel = {
  name: "Paused extension",
  ...variants(PausedExtensionViewExamples.default, {
    Panel: PausedExtensionViewExamples.Panel,
    Chrome: PausedExtensionViewExamples.Chrome,
  }),
};
