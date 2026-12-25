import { dirname } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { createExtensionService } from "./extension-service";
import { testProjectServices } from "./project-services.test-fixture";

export type ExtensionFixtureDeps = Required<
  Pick<
    Parameters<typeof createExtensionService>[0],
    | "extensionApiMode"
    | "projectService"
    | "extensionInstancesService"
    | "installedExtensionSourcesService"
    | "extensionUserDataService"
    | "recovery"
  >
>;

// Tests control exactly when a project rescan or a source watcher runs.
export const testExtensionServices = (
  name: string,
  run: (deps: ExtensionFixtureDeps, tempRoot: string) => Promise<void>,
) =>
  testProjectServices(name, async ({ store, projectService }, storageRoot) => {
    const extensionApiMode = "state" in store ? recordsExtensionApi : legacyExtensionApi;
    const deps = {
      extensionApiMode,
      projectService,
      extensionInstancesService: store.instances,
      installedExtensionSourcesService: store.sources,
      extensionUserDataService: store.extensionUserDataService,
      recovery: store.recovery,
    };
    await run(deps, dirname(storageRoot));
  });
