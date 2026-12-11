import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import type { CommandRunnerEnvironment } from "pstdio-extensions";
import { createCommandEnvironment } from "../features/extensions/command-environment";
import { createTestExtensionProcessOwners } from "./create-test-extension-process-owners";
import { createTestLocalAccount } from "./create-test-local-account";

type EnvironmentParameters = Parameters<typeof createCommandEnvironment>;

export const createTestCommandEnvironment = (
  deps: Omit<EnvironmentParameters[0], "extensionProcessOwners">,
  enabledSources: EnvironmentParameters[1],
  input: EnvironmentParameters[2],
  overrides?: EnvironmentParameters[3],
) => {
  const environment = createCommandEnvironment(
    {
      ...deps,
      extensionApiMode: legacyExtensionApi,
      accountService: Object.assign(createTestLocalAccount(), deps.accountService),
      extensionProcessOwners: createTestExtensionProcessOwners(() => enabledSources),
    },
    enabledSources,
    input,
    overrides,
  );
  if (environment.extensionApiMode?.storage !== "legacy") throw new Error("Released legacy test context required");
  return environment as CommandRunnerEnvironment;
};
