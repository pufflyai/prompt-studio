import type { RuntimeScheduleRecord } from "pst-extensions";
import { storageRecordId } from "pst-sync/records";
import { legacyStorage } from "../../legacy-storage";
import type { ScheduleAdmissionDeps } from "../deps";
import { automationRecords, readDeviceAutomation } from "../device-automations";
import { instanceIdsByExtensionId, isAutomationEnabled } from "../extension-automations";
import type { ProjectExtensionRuntimeSnapshot } from "../project-extension-runtime-snapshot";

// Device bindings always belong to the extension declaring the schedule.
const recordOwner = async (deps: ScheduleAdmissionDeps, projectId: string, extensionId: string, key: string) => {
  const service = automationRecords(deps);
  if (service) {
    // Converted KV entries keep their scoped IDs. Missing or ambiguous
    // bindings must never dispatch the job on a different device.
    const rows = await service
      .forOwner({ projectId, ownerId: extensionId })
      .getMany([key, storageRecordId(["project", projectId, "kv"], key)]);
    const present = rows.filter((row) => row !== undefined);
    return present.length === 1 && present[0]!.value.deviceId === (await deps.environmentService.get()).environmentId;
  }
  const { records } = await legacyStorage(deps).open({ owner: { workbenchId: projectId, extensionId } });
  const record = await records.read(legacyStorage(deps).recordId("project", projectId, key));
  if (record.deleted) return false;
  if (!record.exists) return undefined;
  const value = record.value;
  return (
    !!value &&
    typeof value === "object" &&
    "deviceId" in value &&
    value.deviceId === (await deps.environmentService.get()).environmentId
  );
};

// Discovery failure must not disarm other, assigned jobs.
const confirmedLocal = async (deps: ScheduleAdmissionDeps, projectId: string) => {
  try {
    return (await deps.accountService.projectSyncStatus(projectId)).state === "local";
  } catch {
    return false;
  }
};

const canRunUnassigned = async (
  deps: ScheduleAdmissionDeps,
  projectId: string,
  schedule: RuntimeScheduleRecord,
  phase: "register" | "dispatch",
) => {
  if (schedule.deviceRecordKey) {
    // Setup can create the record after startup. Arm only the timer here and
    // check ownership at both dispatch boundaries, including after a sync import.
    if (phase === "register") return true;
    const owns = await recordOwner(deps, projectId, schedule.extensionId, schedule.deviceRecordKey);
    if (owns !== undefined) return owns;
  }
  // Legacy profiles can still run locally without a singleton record.
  return confirmedLocal(deps, projectId);
};

export const createScheduleAdmission = async (
  deps: ScheduleAdmissionDeps,
  projectId: string,
  snapshot: ProjectExtensionRuntimeSnapshot,
) => {
  const preferences = await deps.extensionAutomationPreferencesService.list(projectId);
  const instanceIds = instanceIdsByExtensionId(snapshot.enabledSources);
  return async (schedule: RuntimeScheduleRecord, phase: "register" | "dispatch" = "dispatch") => {
    const definition = await readDeviceAutomation(deps, projectId, schedule.id, snapshot);
    if (definition) {
      if (!definition.enabled || definition.deviceId !== (await deps.environmentService.get()).environmentId)
        return null;
      return { definition, workspaceId: schedule.workspaceId, skipCatchup: true };
    }
    if (!isAutomationEnabled(schedule, instanceIds.get(schedule.extensionId), preferences)) return null;
    if (!(await canRunUnassigned(deps, projectId, schedule, phase))) return null;
    return { definition: null, workspaceId: schedule.workspaceId, skipCatchup: Boolean(schedule.deviceRecordKey) };
  };
};
