import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import type {
  CommandRunnerEnvironment,
  HostCommandRunnerEnvironment,
  InvocationScope,
  ScopedHostApis,
} from "pst-extensions";
import { runWorkspaceProvisioning } from "../../workspaces/provision-coordinator";
import type { ExtensionsRouteDeps } from "../deps";
import { findFreePort } from "../extension-process-api";
import { createActivityApi } from "./activity";
import { createAutomationApi } from "./automation";
import { createCommonCommandApis } from "./common-apis";
import { createDesktopApi } from "./desktop";
import { createRecordsCommandEnvironment } from "./records-environment";
import { createAccessCheck } from "./resource-access";
import { restrictResourceLinkMutations } from "./resource-link-mutation";
import { resourceReadSignal } from "./resource-read-signal";
import { createResourcesApi } from "./resources";
import { createStorageApi } from "./storage";
import {
  type CommandEnvironmentInput,
  type CommandEnvironmentRuntimeDeps,
  type EnabledSource,
  findEnabledSource,
} from "./types";
import { createViewsApi } from "./views";

export const createCommandEnvironment = (
  deps: ExtensionsRouteDeps,
  enabledSources: EnabledSource[],
  input: CommandEnvironmentInput,
  runtimeDeps: CommandEnvironmentRuntimeDeps = { runWorkspaceProvisioning },
): HostCommandRunnerEnvironment => {
  const enabledSource = findEnabledSource(enabledSources, input.extensionId);
  if (!enabledSource) throw new Error(`Enabled extension instance not found: ${input.extensionId}`);
  if (!deps.extensionApiMode) throw new Error("An app-selected extension API mode is required");
  const common = createCommonCommandApis(deps, enabledSource, input, runtimeDeps);
  const hostApis = common();
  const base = {
    protectInputs: input.protectInputs,
    invocationAuthority: input.invocationAuthority ?? deps.invocationAuthority?.anonymous(input.projectId),
    project: input.project,
    workspaceId: input.workspaceId,
    ...hostApis,
    notifications: createDesktopApi(deps, input, enabledSource),
    views: createViewsApi(deps, input),
    run: input.runId ? { id: input.runId } : undefined,
    schedule: input.scheduleOccurrence ? { occurrence: input.scheduleOccurrence } : undefined,
    notify: { toast: async () => {} },
    automation: createAutomationApi(() => deps.automationService, {
      projectId: input.projectId,
      extensionId: input.extensionId,
    }),
    net: { findFreePort: async (portInput?: { host?: string }) => findFreePort(portInput?.host) },
  };
  if (deps.extensionApiMode.storage === "records")
    return createRecordsCommandEnvironment({ deps, input, enabledSource, base, common });
  const scoped = (
    scope?: InvocationScope,
    authority?: CommandEnvironmentInput["invocationAuthority"],
  ): ScopedHostApis => {
    const signal = resourceReadSignal(scope);
    const apis = {
      ...common(scope, authority),
      resources: {
        ...createResourcesApi(deps, { ...input, signal }),
        checkAccess: createAccessCheck(deps, {
          projectId: input.projectId,
          extensionId: input.extensionId,
          signal,
          authority,
        }),
      },
      storage: createStorageApi(deps, {
        scope,
        extensionId: input.extensionId,
        extensionInstanceId: enabledSource.instance.id,
        source: enabledSource.installedSource,
        projectId: input.projectId,
        signal: scope?.signal,
        privateAuthority: Boolean(authority?.subject),
      }),
    };
    return input.resourceLinksReadOnly ? restrictResourceLinkMutations(apis) : apis;
  };
  return {
    ...base,
    ...scoped(),
    extensionApiMode: legacyExtensionApi,
    activity: createActivityApi(deps, { projectId: input.projectId, enabledSource }),
    activityForInvocation: (source) => createActivityApi(deps, { projectId: input.projectId, enabledSource, source }),
    withScope: scoped,
  } satisfies CommandRunnerEnvironment;
};
