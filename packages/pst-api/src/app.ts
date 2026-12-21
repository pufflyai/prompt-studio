import { websocket } from "hono/bun";
import { selectDatabaseProvider } from "pst-db/provider";
import type { AppDependencies, CreateAppInput } from "./app-contracts";
import { logStartupPhase } from "./lib/startup-phase";
import { openAppDatabase } from "./open-app-database";

export const apiWebSocket = websocket;
export type { AppConfig, ExtensionRelease } from "./app-config";
export { resolveAppConfig } from "./app-config";
export type { AppDependencies, AppHost, AppLifecycle, CreateAppInput } from "./app-contracts";
export { closeBeforeFatalExit } from "./fatal-close";
export { disableExtensionPreparationTimeout } from "./features/extensions/extension-request-timeout";
export { assertListenHostAllowed } from "./listen-host";

export const createApp = async (input: CreateAppInput, dependencies?: AppDependencies) => {
  if (selectDatabaseProvider() === "sqlite") {
    const { buildSqliteApp } = await import("./build-sqlite-app");
    const app = await buildSqliteApp(input, dependencies);
    logStartupPhase("app_ready");
    return app;
  }
  let services: Promise<typeof import("./app-services")> | undefined;
  const database = await openAppDatabase(
    input.config.database.path,
    {
      onDatabaseLockAcquired() {
        input.lifecycle?.onDatabaseLockAcquired?.();
        services = import("./app-services");
        // Opening owns the worker until the service graph is ready or its import fails.
        void services.catch(() => {});
      },
    },
    input.config.storage.root,
  );
  try {
    const app = await (await services!).buildApp(input, dependencies, database);
    logStartupPhase("app_ready");
    return app;
  } catch (error) {
    try {
      await database.close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "App startup and database cleanup failed");
    }
    throw error;
  }
};
export { bundledDatabase, bundledSchemaVersion } from "pst-db";
