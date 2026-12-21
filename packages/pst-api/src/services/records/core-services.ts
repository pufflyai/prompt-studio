import type { SubmissionCheck } from "pst-db/sqlite";
import { createCoreResourceActivity } from "../core-records/activity";
import type { ActivityInput } from "../core-records/activity-types";
import { createHistoryLists } from "../core-records/history/history-list";
import { createHistoryRelations } from "../core-records/history/relations";
import { createHistorySessionReads } from "../core-records/history/session-reads";
import { createHistorySnapshots } from "../core-records/history/snapshots";
import { createHistoryWorkspaceReads, type HistoryWorkspaceReadOptions } from "../core-records/history/workspace-reads";
import { createCoreResourceLinks } from "../core-records/links";
import type { createPreferenceUsage } from "../core-records/preference-usage";
import { createCorePreferences } from "../core-records/preferences";
import { createCoreProjectInfo } from "../core-records/project-info";
import type { createProjectLinkAdmission } from "../core-records/project-link-admission";
import { createCorePublishedExtensions } from "../core-records/published-extension";
import type { PublishedExtensionInput } from "../core-records/published-extension-types";
import { createResourceEdges } from "../core-records/resource-edges";
import { createCoreResourceNumbers } from "../core-records/resource-numbers/service";
import { createCoreSeen } from "../core-records/seen";
import { createSettingModelInputs, type SettingModelInputOptions } from "../core-records/setting-model-inputs";
import { createSettingSourceFactory } from "../core-records/setting-source";
import { createFileReferenceGuard, type OpenRecordsSpace } from "./file-reference-guard";
import { ownerKey } from "./identity";
import { localGuardConflicts } from "./local-guards";
import type { SpaceHandle } from "./service";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "./types";

export const createCoreRecordServices = (input: {
  context: AppRecordsInput;
  records: RecordsService;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  peek(owner: RecordsOwner): SpaceHandle | undefined;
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
  const historyInput = (options: HistoryWorkspaceReadOptions) => ({
    ...options,
    records,
    local: context.local,
    relations: history,
    open,
    peek: input.peek,
    exists: input.exists,
  });
  const preferences = createCorePreferences({
    records,
    open,
    peek: input.peek,
    local: context.local,
    serial,
    measure: input.measure,
    privateOwner: context.privateOwner,
  });
  const settingSource = createSettingSourceFactory({ preferences, records });
  // SQLite submissions use RecordView.at. A canonical rev alone misses offline pending edits.
  const checkSubmission: SubmissionCheck = (projectId, ownerId, guard) => {
    const owner = { projectId, ownerId };
    const space = input.peek(owner);
    if (!space || !guard.revision) return false;
    try {
      return !localGuardConflicts(space, ownerId, `${ownerKey(owner)}:${ownerId}`, [
        { id: guard.recordId, at: guard.revision },
      ]).length;
    } catch {
      // Expired or foreign observations cannot authorize new work.
      return false;
    }
  };
  const links = createCoreResourceLinks({
    touchSource(resource) {
      if (resource.extensionId !== "pstdio" || (resource.device && resource.device.id !== context.deviceId)) return;
      const { type, id, projectId } = resource;
      if (type === "session" || type === "workspace" || type === "project")
        context.local.history.touchLinkSource(type, projectId, id);
    },
    open: (projectId) => open({ projectId, ownerId: "core" }),
    serial,
    admission: input.sourceAdmission,
    history: history.links,
    fileReferences: createFileReferenceGuard({ home: context.home, spaces: input.spaces }),
  });
  return {
    checkSubmission,
    resourceEdges: createResourceEdges({
      links,
      history,
      deviceId: context.deviceId,
      open: (projectId) => open({ projectId, ownerId: "core" }),
      admission: input.sourceAdmission,
    }),
    history,
    historyLists: (options: HistoryWorkspaceReadOptions) => createHistoryLists(historyInput(options)),
    historySnapshots: (options: HistoryWorkspaceReadOptions) => createHistorySnapshots(historyInput(options)),
    historySessionReads: (options: HistoryWorkspaceReadOptions) => createHistorySessionReads(historyInput(options)),
    historyWorkspaceReads: (options: HistoryWorkspaceReadOptions) => createHistoryWorkspaceReads(historyInput(options)),
    preferences,
    settingSource,
    settingModelInputs: (options: SettingModelInputOptions) =>
      createSettingModelInputs({ ...options, preferences, source: settingSource }),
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
    links,
    projectInfo: createCoreProjectInfo(records),
  };
};
