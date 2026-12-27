import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import type {
  CommandRunnerEnvironment,
  InvocationScope,
  RecordsCommandRunnerEnvironment,
  RecordsScopedHostApis,
} from "pst-extensions";
import { createResourceActivityApi } from "../../activity/resource-activity-api";
import type { ExtensionsRouteDeps } from "../deps";
import { createPublicationStorageAccess } from "../publication/storage-access";
import { createRecordFilesApi } from "./blobs";
import type { createCommonCommandApis } from "./common-apis";
import { createRecordsResourcesApi } from "./records-resources";
import { createRecordsStorageApi } from "./records-storage";
import { createAccessCheck } from "./resource-access";
import { restrictResourceLinkMutations } from "./resource-link-mutation";
import { resourceReadSignal } from "./resource-read-signal";
import { createSessionActions } from "./session-actions";
import type { CommandEnvironmentInput, EnabledSource } from "./types";

type Base = Omit<
  CommandRunnerEnvironment,
  "extensionApiMode" | "storage" | "resources" | "activity" | "activityForInvocation" | "withScope"
>;

export const createRecordsCommandEnvironment = (options: {
  deps: ExtensionsRouteDeps;
  input: CommandEnvironmentInput;
  enabledSource: EnabledSource;
  common: ReturnType<typeof createCommonCommandApis>;
  base: Base;
}): RecordsCommandRunnerEnvironment => {
  const { deps, input, enabledSource, common, base } = options;
  const records = deps.recordsService;
  if (!records) throw new Error("Records storage is unavailable in this host");
  const access = createPublicationStorageAccess(deps, {
    projectId: input.projectId,
    extensionId: input.extensionId,
    extensionInstanceId: enabledSource.instance.id,
    source: enabledSource.installedSource,
  });
  const scoped = (
    scope?: InvocationScope,
    authority?: CommandEnvironmentInput["invocationAuthority"],
  ): RecordsScopedHostApis => {
    const { sessions: legacySessions, ...apis } = common(scope, authority);
    const { listActivity: _lifecycleActivity, ...sessions } = legacySessions;
    const storage = createRecordsStorageApi({
      records,
      ...input,
      access,
      scope,
      signal: scope?.signal,
      files: createRecordFilesApi(deps, {
        projectId: input.projectId,
        extensionId: input.extensionId,
        extensionInstanceId: enabledSource.instance.id,
        signal: scope?.signal,
      }),
    });
    const signal = resourceReadSignal(scope);
    const result = {
      ...apis,
      sessions: {
        ...sessions,
        actions: createSessionActions({
          events: deps.activityEventsService,
          projectId: input.projectId,
          extensionId: input.extensionId,
          signal: scope?.signal,
          authority,
        }),
      },
      storage,
      resources: {
        ...createRecordsResourcesApi(deps, { ...input, signal }, access),
        checkAccess: createAccessCheck(deps, {
          projectId: input.projectId,
          extensionId: input.extensionId,
          signal,
          authority,
        }),
      },
    };
    return input.resourceLinksReadOnly ? restrictResourceLinkMutations(result) : result;
  };
  const activity: NonNullable<RecordsCommandRunnerEnvironment["activityForInvocation"]> = (source) =>
    createResourceActivityApi(deps, {
      projectId: input.projectId,
      extensionId: input.extensionId,
      userInitiated: source === "dashboard" || source === "command-panel",
    });
  return {
    ...base,
    ...scoped(),
    extensionApiMode: recordsExtensionApi,
    activity: activity(),
    activityForInvocation: activity,
    withScope: scoped,
  };
};
