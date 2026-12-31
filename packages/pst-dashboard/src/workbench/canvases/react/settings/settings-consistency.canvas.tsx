import { frame, variants } from "../../example-frame";
import * as PreferenceSavesExamples from "../renderers/settings/preference-saves.examples";
import * as WorkflowStatusSettingsExamples from "../statuses/workflow-status-settings.examples";
import * as AppWideExtensionSettingsExamples from "./app-wide-extension-settings.examples";
import * as SettingsConsistencyExamples from "./settings-consistency.examples";
import * as SettingsEmbeddedViewsExamples from "./settings-embedded-views.examples";
import * as SettingsOverlayExamples from "./settings-overlay.examples";
import * as SettingsProgressiveLoadingExamples from "./settings-progressive-loading.examples";

export default { title: "Product/Settings/Navigation" };

export const ExtensionSettings = {
  name: "Consistent settings",
  fullscreen: true,
  ...variants(SettingsConsistencyExamples.default, {
    "Extension settings": SettingsConsistencyExamples.ExtensionSettings,
    "Navigation loading": SettingsConsistencyExamples.NavigationLoading,
    "Content loading": SettingsConsistencyExamples.ContentLoading,
    "Navigation and content loading": SettingsConsistencyExamples.NavigationAndContentLoading,
  }),
};

export const Settings = {
  name: "Settings",
  fullscreen: true,
  ...frame(SettingsConsistencyExamples.default, SettingsConsistencyExamples.Settings),
};

export const FirstProject = {
  name: "Shared preferences",
  fullscreen: true,
  ...variants(AppWideExtensionSettingsExamples.default, {
    "First project": AppWideExtensionSettingsExamples.FirstProject,
    "Second project": AppWideExtensionSettingsExamples.SecondProject,
  }),
};

export const IndependentEventsAndDisposal = {
  name: "Embedded view",
  fullscreen: true,
  ...frame(SettingsEmbeddedViewsExamples.default, SettingsEmbeddedViewsExamples.IndependentEventsAndDisposal),
};

export const CenteredClose = {
  name: "Settings dialog",
  fullscreen: true,
  ...variants(SettingsOverlayExamples.default, {
    "Centered close": SettingsOverlayExamples.CenteredClose,
    "Navigation retention": SettingsOverlayExamples.NavigationRetention,
  }),
};

export const IndependentCollections = {
  name: "Independent loading",
  fullscreen: true,
  ...frame(SettingsProgressiveLoadingExamples.default, SettingsProgressiveLoadingExamples.IndependentCollections),
};

export const Saves = {
  name: "Save preferences",
  ...frame(PreferenceSavesExamples.default, PreferenceSavesExamples.Saves),
};

export const SeveralProvidersAndReadOnly = {
  name: "Workflow status editor",
  fullscreen: true,
  ...variants(WorkflowStatusSettingsExamples.default, {
    "Several providers and read only": WorkflowStatusSettingsExamples.SeveralProvidersAndReadOnly,
    Loading: WorkflowStatusSettingsExamples.Loading,
    "Already loaded": WorkflowStatusSettingsExamples.AlreadyLoaded,
    "Save failure": WorkflowStatusSettingsExamples.SaveFailure,
    "Provider isolation": WorkflowStatusSettingsExamples.ProviderIsolation,
  }),
};
