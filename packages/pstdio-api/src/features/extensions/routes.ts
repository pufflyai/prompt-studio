import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../types";
import type { RouteDeps } from "../deps";
import type { ExtensionsRouteDeps, ExtensionWebviewMetadataDeps, ExtensionWebviewRouteDeps } from "./deps";
import { createDeviceAutomationRoutes } from "./device-automation-routes";
import {
  createExtensionNotificationHandler,
  createExtensionNotificationRoute,
} from "./endpoints/create-extension-notification";
import { dispatchExtensionEventHandler, dispatchExtensionEventRoute } from "./endpoints/dispatch-extension-event";
import { enableInstalledExtensionHandler, enableInstalledExtensionRoute } from "./endpoints/enable-installed-extension";
import { executeExtensionCommandHandler, executeExtensionCommandRoute } from "./endpoints/execute-extension-command";
import { exportProjectExtensionHandler, exportProjectExtensionRoute } from "./endpoints/export-project-extension";
import {
  getExtensionArtifactImageUrlHandler,
  getExtensionArtifactImageUrlRoute,
  listExtensionArtifactsHandler,
  listExtensionArtifactsRoute,
  readExtensionArtifactTextHandler,
  readExtensionArtifactTextRoute,
} from "./endpoints/extension-artifacts";
import {
  checkExtensionConnectionHandler,
  checkExtensionConnectionRoute,
  configureExtensionConnectionHandler,
  configureExtensionConnectionRoute,
  deleteExtensionConnectionHandler,
  deleteExtensionConnectionRoute,
  listExtensionConnectionsHandler,
  listExtensionConnectionsRoute,
} from "./endpoints/extension-connections";
import { extensionDiagnosticsHandler, extensionDiagnosticsRoute } from "./endpoints/extension-diagnostics";
import {
  deleteExtensionFileHandler,
  deleteExtensionFileRoute,
  getExtensionFileContentHandler,
  getExtensionFileContentRoute,
  listExtensionFilesHandler,
  listExtensionFilesRoute,
  uploadExtensionCommandFileHandler,
  uploadExtensionCommandFileRoute,
  uploadExtensionFileHandler,
  uploadExtensionFileRoute,
} from "./endpoints/extension-files";
import {
  disconnectExtensionOAuthHandler,
  disconnectExtensionOAuthRoute,
  extensionOAuthCallbackHandler,
  extensionOAuthCallbackRoute,
  extensionOAuthStatusHandler,
  extensionOAuthStatusRoute,
  startExtensionOAuthHandler,
  startExtensionOAuthRoute,
} from "./endpoints/extension-oauth";
import {
  editExtensionCredentialsHandler,
  editExtensionCredentialsRoute,
  getExtensionProcessEnvironmentHandler,
  getExtensionProcessEnvironmentRoute,
  grantExtensionProcessEnvironmentHandler,
  grantExtensionProcessEnvironmentRoute,
  revokeExtensionProcessEnvironmentHandler,
  revokeExtensionProcessEnvironmentRoute,
} from "./endpoints/extension-process-environment";
import {
  deleteGlobalExtensionSettingHandler,
  deleteGlobalExtensionSettingRoute,
  deleteProjectExtensionSettingHandler,
  deleteProjectExtensionSettingRoute,
  getGlobalExtensionSettingHandler,
  getGlobalExtensionSettingRoute,
  getProjectExtensionSettingHandler,
  getProjectExtensionSettingRoute,
  listGlobalExtensionSettingsHandler,
  listGlobalExtensionSettingsRoute,
  listProjectExtensionSettingsHandler,
  listProjectExtensionSettingsRoute,
  updateGlobalExtensionSettingHandler,
  updateGlobalExtensionSettingRoute,
  updateProjectExtensionSettingHandler,
  updateProjectExtensionSettingRoute,
} from "./endpoints/extension-settings";
import {
  getExtensionContributionsHandler,
  getExtensionContributionsRoute,
} from "./endpoints/get-extension-contributions";
import {
  getMarketplaceExtensionContributionsHandler,
  getMarketplaceExtensionContributionsRoute,
} from "./endpoints/get-marketplace-extension-contributions";
import { getProjectExtensionUiHandler, getProjectExtensionUiRoute } from "./endpoints/get-project-extension-ui";
import {
  inspectGitHubHandler,
  inspectGitHubRoute,
  inspectInstallTargetHandler,
  inspectInstallTargetRoute,
} from "./endpoints/inspect-installation";
import { installExtensionHandler, installExtensionRoute } from "./endpoints/install-extension";
import { listExtensionAppearanceHandler, listExtensionAppearanceRoute } from "./endpoints/list-extension-appearance";
import { listExtensionCommandsHandler, listExtensionCommandsRoute } from "./endpoints/list-extension-commands";
import { listProjectExtensionsHandler, listProjectExtensionsRoute } from "./endpoints/list-project-extensions";
import { reloadProjectExtensionHandler, reloadProjectExtensionRoute } from "./endpoints/reload-project-extension";
import {
  setExtensionAutomationEnabledHandler,
  setExtensionAutomationEnabledRoute,
} from "./endpoints/set-extension-automation-enabled";
import {
  setProjectExtensionEnabledHandler,
  setProjectExtensionEnabledRoute,
} from "./endpoints/set-project-extension-enabled";
import {
  uninstallProjectExtensionHandler,
  uninstallProjectExtensionRoute,
} from "./endpoints/uninstall-project-extension";
import { upgradeExtensionReviewHandler, upgradeExtensionReviewRoute } from "./endpoints/upgrade-extension-review";
import { upgradeProjectExtensionHandler, upgradeProjectExtensionRoute } from "./endpoints/upgrade-project-extension";
import {
  getGlobalWebviewPreferenceHandler,
  getGlobalWebviewPreferenceRoute,
  getWebviewPreferenceHandler,
  getWebviewPreferenceRoute,
  setGlobalWebviewPreferenceHandler,
  setGlobalWebviewPreferenceRoute,
  setWebviewPreferenceHandler,
  setWebviewPreferenceRoute,
} from "./endpoints/webview-preferences";
import {
  createProjectExtensionLifecycle,
  type ProjectExtensionLifecycleRouteDeps,
} from "./project-extension-lifecycle";
import { publicationRoutes } from "./publication/routes";
import { PublicationChangedError, PublicationUpdateRequiredError } from "./publication/types";

type ExtensionRoutes = OpenAPIHono<AppBindings>;

const registerInstalledExtensionRoutes = (
  routes: ExtensionRoutes,
  deps: Parameters<typeof enableInstalledExtensionHandler>[0],
) => {
  routes.openapi(enableInstalledExtensionRoute, enableInstalledExtensionHandler(deps));
};

const registerExtensionWorkbenchRoutes = (
  routes: ExtensionRoutes,
  deps: ExtensionsRouteDeps & ExtensionWebviewMetadataDeps,
) => {
  routes.openapi(listExtensionAppearanceRoute, listExtensionAppearanceHandler(deps));
  routes.openapi(listExtensionCommandsRoute, listExtensionCommandsHandler(deps));
  routes.openapi(getProjectExtensionUiRoute, getProjectExtensionUiHandler(deps));
  routes.openapi(executeExtensionCommandRoute, executeExtensionCommandHandler(deps));
  routes.openapi(createExtensionNotificationRoute, createExtensionNotificationHandler(deps));
  routes.openapi(dispatchExtensionEventRoute, dispatchExtensionEventHandler(deps));
};

const registerExtensionFileRoutes = (routes: ExtensionRoutes, deps: ExtensionsRouteDeps) => {
  routes.openapi(uploadExtensionCommandFileRoute, uploadExtensionCommandFileHandler(deps));
  routes.openapi(uploadExtensionFileRoute, uploadExtensionFileHandler(deps));
  routes.openapi(listExtensionFilesRoute, listExtensionFilesHandler(deps));
  routes.openapi(getExtensionFileContentRoute, getExtensionFileContentHandler(deps));
  routes.openapi(deleteExtensionFileRoute, deleteExtensionFileHandler(deps));
};

const registerExtensionArtifactRoutes = (
  routes: ExtensionRoutes,
  deps: ExtensionsRouteDeps & ExtensionWebviewRouteDeps,
) => {
  routes.openapi(listExtensionArtifactsRoute, listExtensionArtifactsHandler(deps));
  routes.openapi(readExtensionArtifactTextRoute, readExtensionArtifactTextHandler(deps));
  routes.openapi(getExtensionArtifactImageUrlRoute, getExtensionArtifactImageUrlHandler(deps));
};

const registerProjectExtensionRoutes = (
  routes: ExtensionRoutes,
  deps: ProjectExtensionLifecycleRouteDeps & ExtensionWebviewMetadataDeps,
) => {
  routes.openapi(exportProjectExtensionRoute, exportProjectExtensionHandler(deps));
  routes.openapi(listProjectExtensionsRoute, listProjectExtensionsHandler(deps));
  routes.openapi(inspectGitHubRoute, inspectGitHubHandler(deps));
  routes.openapi(inspectInstallTargetRoute, inspectInstallTargetHandler(deps));
  routes.openapi(installExtensionRoute, installExtensionHandler(deps));
  routes.openapi(extensionDiagnosticsRoute, extensionDiagnosticsHandler(deps));
  routes.openapi(getMarketplaceExtensionContributionsRoute, getMarketplaceExtensionContributionsHandler(deps));
  routes.openapi(getExtensionContributionsRoute, getExtensionContributionsHandler(deps));
  routes.openapi(setProjectExtensionEnabledRoute, setProjectExtensionEnabledHandler(deps));
  routes.openapi(setExtensionAutomationEnabledRoute, setExtensionAutomationEnabledHandler(deps));
  routes.openapi(reloadProjectExtensionRoute, reloadProjectExtensionHandler(deps));
  routes.openapi(upgradeProjectExtensionRoute, upgradeProjectExtensionHandler(deps));
  routes.openapi(upgradeExtensionReviewRoute, upgradeExtensionReviewHandler(deps));
  routes.openapi(uninstallProjectExtensionRoute, uninstallProjectExtensionHandler(deps));
};

const registerExtensionSettingsRoutes = (routes: ExtensionRoutes, deps: ExtensionsRouteDeps) => {
  routes.openapi(listExtensionConnectionsRoute, listExtensionConnectionsHandler(deps));
  routes.openapi(configureExtensionConnectionRoute, configureExtensionConnectionHandler(deps));
  routes.openapi(checkExtensionConnectionRoute, checkExtensionConnectionHandler(deps));
  routes.openapi(startExtensionOAuthRoute, startExtensionOAuthHandler(deps));
  routes.openapi(extensionOAuthStatusRoute, extensionOAuthStatusHandler(deps));
  routes.openapi(disconnectExtensionOAuthRoute, disconnectExtensionOAuthHandler(deps));
  routes.openapi(extensionOAuthCallbackRoute, extensionOAuthCallbackHandler(deps));
  routes.openapi(deleteExtensionConnectionRoute, deleteExtensionConnectionHandler(deps));
  routes.openapi(getExtensionProcessEnvironmentRoute, getExtensionProcessEnvironmentHandler(deps));
  routes.openapi(grantExtensionProcessEnvironmentRoute, grantExtensionProcessEnvironmentHandler(deps));
  routes.openapi(editExtensionCredentialsRoute, editExtensionCredentialsHandler(deps));
  routes.openapi(revokeExtensionProcessEnvironmentRoute, revokeExtensionProcessEnvironmentHandler(deps));
  routes.openapi(listProjectExtensionSettingsRoute, listProjectExtensionSettingsHandler(deps));
  routes.openapi(getProjectExtensionSettingRoute, getProjectExtensionSettingHandler(deps));
  routes.openapi(updateProjectExtensionSettingRoute, updateProjectExtensionSettingHandler(deps));
  routes.openapi(deleteProjectExtensionSettingRoute, deleteProjectExtensionSettingHandler(deps));
  routes.openapi(listGlobalExtensionSettingsRoute, listGlobalExtensionSettingsHandler(deps));
  routes.openapi(getGlobalExtensionSettingRoute, getGlobalExtensionSettingHandler(deps));
  routes.openapi(updateGlobalExtensionSettingRoute, updateGlobalExtensionSettingHandler(deps));
  routes.openapi(deleteGlobalExtensionSettingRoute, deleteGlobalExtensionSettingHandler(deps));
};

export const createExtensionRoutes = (
  deps: ExtensionsRouteDeps &
    ExtensionWebviewMetadataDeps &
    ExtensionWebviewRouteDeps &
    Pick<RouteDeps, "installedExtensionSourcesService" | "webviewPreferencesDBService">,
) => {
  const routes = new OpenAPIHono<AppBindings>();
  routes.onError((error, c) => {
    if (error instanceof PublicationUpdateRequiredError || error instanceof PublicationChangedError)
      return c.json({ error: error.message }, 409);
    throw error;
  });

  routes.route("/", publicationRoutes(deps));
  routes.route("/", createDeviceAutomationRoutes(deps));
  registerInstalledExtensionRoutes(routes, deps);
  registerExtensionWorkbenchRoutes(routes, deps);
  registerExtensionFileRoutes(routes, deps);
  registerExtensionArtifactRoutes(routes, deps);
  registerProjectExtensionRoutes(routes, {
    ...deps,
    projectExtensionLifecycle: createProjectExtensionLifecycle(deps),
  });
  registerExtensionSettingsRoutes(routes, deps);
  routes.openapi(getWebviewPreferenceRoute, getWebviewPreferenceHandler(deps));
  routes.openapi(setWebviewPreferenceRoute, setWebviewPreferenceHandler(deps));
  routes.openapi(getGlobalWebviewPreferenceRoute, getGlobalWebviewPreferenceHandler(deps));
  routes.openapi(setGlobalWebviewPreferenceRoute, setGlobalWebviewPreferenceHandler(deps));

  return routes;
};
