import { createCoreResourceActivity } from "../core-records/activity";
import type { ActivityInput } from "../core-records/activity-types";
import { createHistoryRelations } from "../core-records/history/relations";
import { createCoreResourceLinks } from "../core-records/links";
import type { createPreferenceUsage } from "../core-records/preference-usage";
import { createCorePreferences } from "../core-records/preferences";
import { createCoreProjectInfo } from "../core-records/project-info";
import type { createProjectLinkAdmission } from "../core-records/project-link-admission";
import { createCorePublishedExtensions } from "../core-records/published-extension";
import type { PublishedExtensionInput } from "../core-records/published-extension-types";
import { createCoreResourceNumbers } from "../core-records/resource-numbers/service";
import { createCoreSeen } from "../core-records/seen";
import { createFileReferenceGuard, type OpenRecordsSpace } from "./file-reference-guard";
import type { SpaceHandle } from "./service";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "./types";

export const createCoreRecordServices = (input: {
  context: AppRecordsInput;
  records: RecordsService;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  exists(owner: RecordsOwner): boolean;
  serial<T>(key: string, run: () => Promise<T>): Promise<T>;
  sourceAdmission: ReturnType<typeof createProjectLinkAdmission>;
  measure: ReturnType<typeof createPreferenceUsage>;
  spaces(): Iterable<OpenRecordsSpace>;
}) => {
  const { context, records, open, serial } = input;
  const history = createHistoryRelations({
    records,
    open,
    exists: input.exists,
    local: context.local,
    deviceId: context.deviceId,
    privateOwner: context.privateOwner,
    admission: input.sourceAdmission,
  });
  return {
    history,
    seen: createCoreSeen({
      records,
      local: context.local,
      deviceId: context.deviceId,
      privateOwner: context.privateOwner,
      serial: (projectId, principal, run) => records.withProjectAdmission(projectId, `seen:${principal}`, run),
    }),
    resourceNumbers: createCoreResourceNumbers({
      records,
      deviceId: context.deviceId,
      open: (projectId) => open({ projectId, ownerId: "core" }),
      serial: (projectId, run) => records.withProjectAdmission(projectId, "resource-numbers", run),
      assets: (owner) => records.forAssets(owner),
    }),
    resourceActivity: (options: Pick<ActivityInput, "projectId" | "resourceReference">) =>
      createCoreResourceActivity({
        ...options,
        records,
        serial: (key, run) => records.withProjectAdmission(options.projectId, key, run),
      }),
    publishedExtensions: (
      options: Pick<PublishedExtensionInput, "projectId" | "authorizeWrite" | "readPolicy" | "signal">,
    ) =>
      createCorePublishedExtensions({
        ...options,
        records,
        serial: (key, run) => records.withProjectAdmission(options.projectId, key, run),
      }),
    links: createCoreResourceLinks({
      open: (projectId) => open({ projectId, ownerId: "core" }),
      serial,
      admission: input.sourceAdmission,
      history: history.links,
      fileReferences: createFileReferenceGuard({ home: context.home, spaces: input.spaces }),
    }),
    projectInfo: createCoreProjectInfo(records),
    preferences: createCorePreferences({
      records,
      open,
      local: context.local,
      serial,
      measure: input.measure,
      privateOwner: context.privateOwner,
    }),
  };
};
