import type { AppDependencies, CreateAppInput } from "../app-contracts";
import { logStartupPhase } from "../lib/startup-phase";
import { openLegacyAppDatabase } from "../open-legacy-app-database";

// Only fixtures and offline upgrade rehearsals may start the old worker.
export const createLegacyTestApp = async (input: CreateAppInput, dependencies?: AppDependencies) => {
  let services: Promise<typeof import("../app-services")> | undefined;
  const database = await openLegacyAppDatabase(
    input.config.database.path,
    {
      onDatabaseLockAcquired() {
        input.lifecycle?.onDatabaseLockAcquired?.();
        services = import("../app-services");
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
