import { websocket } from "hono/bun";
import type { AppDependencies, CreateAppInput } from "./app-contracts";
import { logStartupPhase } from "./lib/startup-phase";

export const apiWebSocket = websocket;
export type { AppConfig, ExtensionRelease } from "./app-config";
export { resolveAppConfig } from "./app-config";
export type { AppDependencies, AppHost, AppLifecycle, CreateAppInput } from "./app-contracts";
export { closeBeforeFatalExit } from "./fatal-close";
export { disableExtensionPreparationTimeout } from "./features/extensions/extension-request-timeout";
export { assertListenHostAllowed } from "./listen-host";

export const createApp = async (input: CreateAppInput, dependencies?: AppDependencies) => {
  const { buildSqliteApp } = await import("./build-sqlite-app");
  const app = await buildSqliteApp(input, dependencies);
  logStartupPhase("app_ready");
  return app;
};
export { bundledDatabase } from "pst-db/runtime";
export type { RuntimeActivitySummary, RuntimeHost, RuntimeOwnerType } from "./features/runtime/routes";

/** Publication preparation is a local runtime operation; load it only on the explicit CLI path. */
export const prepareRegistryPublication = async (
  ...args: Parameters<typeof import("./features/extensions/prepare-registry-publication").prepareRegistryPublication>
) => {
  const publication = await import("./features/extensions/prepare-registry-publication");
  return publication.prepareRegistryPublication(...args);
};
