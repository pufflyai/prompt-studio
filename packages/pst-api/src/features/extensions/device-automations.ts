import { historicalContributionId } from "pst-api-contracts/extension-host";
import { canonicalRuntimeId } from "pst-extensions";
import {
  type DeviceAutomation,
  deviceAutomationSchema,
  deviceAutomationsOwnerId,
  projectAssignments,
} from "../../services/core-records/automations";
import { legacyStorage } from "../legacy-storage";

import type { ExtensionsRouteDeps } from "./deps";
import { instanceIdsByExtensionId, isAutomationEnabled } from "./extension-automations";
import type { ProjectExtensionRuntimeSnapshot } from "./project-extension-runtime-snapshot";

export { type DeviceAutomation, deviceAutomationSchema, deviceAutomationsOwnerId };

export const automationRecords = (deps: ExtensionsRouteDeps) => {
  if (deps.extensionApiMode?.storage !== "records") return;
  if (!deps.recordsService) throw new Error("Records storage is unavailable in this host");
  return deps.recordsService;
};

export const openDeviceAutomations = (deps: ExtensionsRouteDeps, projectId: string) =>
  legacyStorage(deps).open({ owner: { workbenchId: projectId, extensionId: deviceAutomationsOwnerId } });

export const listDeviceAutomations = async (deps: ExtensionsRouteDeps, projectId: string) => {
  const { runtime } = await deps.extensionRuntimeCatalog.get(projectId);
  const seen = new Set<string>();
  const records = automationRecords(deps);
  const assignments = records
    ? await projectAssignments(records, projectId).list()
    : (await (await openDeviceAutomations(deps, projectId)).records.list()).map((record) =>
        deviceAutomationSchema.parse(record.value),
      );
  return assignments.map((definition) => {
    const scheduleId = canonicalRuntimeId(runtime, definition.scheduleId);
    if (seen.has(scheduleId)) throw new Error(`Conflicting automation assignments: ${scheduleId}`);
    seen.add(scheduleId);
    return { ...definition, scheduleId };
  });
};

export const scheduleIdentity = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  id: string,
  snapshot?: ProjectExtensionRuntimeSnapshot,
) => {
  const { runtime } = snapshot ?? (await deps.extensionRuntimeCatalog.get(projectId));
  const scheduleId = canonicalRuntimeId(runtime, id);
  const schedule = runtime.schedules.find((entry) => entry.id === scheduleId);
  return {
    scheduleId,
    recordId: schedule
      ? (historicalContributionId({ extensionId: schedule.extensionId, kind: "schedule", id: schedule.localId }) ??
        scheduleId)
      : id,
  };
};

export const readDeviceAutomation = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  scheduleId: string,
  snapshot?: ProjectExtensionRuntimeSnapshot,
) => {
  const identity = await scheduleIdentity(deps, projectId, scheduleId, snapshot);
  const records = automationRecords(deps);
  if (records) {
    const { value } = await projectAssignments(records, projectId).read(identity);
    return value && { ...value, scheduleId: identity.scheduleId };
  }
  const record = await readAssignment((await openDeviceAutomations(deps, projectId)).records, identity);
  return record.exists && !record.deleted
    ? { ...deviceAutomationSchema.parse(record.value), scheduleId: identity.scheduleId }
    : null;
};

type AutomationRecords = Parameters<
  Parameters<Awaited<ReturnType<typeof openDeviceAutomations>>["records"]["transaction"]>[0]
>[0];

const readAssignment = async (
  records: Pick<AutomationRecords, "read">,
  identity: { scheduleId: string; recordId: string },
) => {
  const previous = await records.read(identity.recordId);
  if (identity.recordId === identity.scheduleId) return previous;
  const current = await records.read(identity.scheduleId);
  if (previous.exists && current.exists) throw new Error(`Conflicting automation assignments: ${identity.scheduleId}`);
  return current.exists ? current : previous;
};

// Legacy writes hold the owner lock. Records writes carry the read observation
// through the conditional commit, including when a remote edit arrives.
const changeDeviceAutomations = async <T>(
  deps: ExtensionsRouteDeps,
  projectId: string,
  identity: { scheduleId: string; recordId: string },
  change: (assignment: {
    exists: boolean;
    value: DeviceAutomation | null;
    save(value: DeviceAutomation): Promise<void>;
  }) => Promise<T>,
) => {
  const service = automationRecords(deps);
  if (service) return change(await projectAssignments(service, projectId).read(identity));
  return (await openDeviceAutomations(deps, projectId)).records.transaction(async (records) => {
    const row = await readAssignment(records, identity);
    return change({
      exists: row.exists,
      value: row.exists && !row.deleted ? deviceAutomationSchema.parse(row.value) : null,
      async save(value) {
        await records.commit({
          operationId: crypto.randomUUID(),
          edits: [{ recordId: row.exists ? row.recordId : identity.recordId, replace: value }],
        });
      },
    });
  });
};

const changes = new WeakMap<object, Map<string, Promise<unknown>>>();
const serializeAutomationChange = <T>(deps: ExtensionsRouteDeps, projectId: string, change: () => Promise<T>) => {
  const storage = automationRecords(deps) ?? legacyStorage(deps);
  let projects = changes.get(storage);
  if (!projects) {
    projects = new Map();
    changes.set(storage, projects);
  }
  const result = (projects.get(projectId) ?? Promise.resolve()).catch(() => {}).then(change);
  projects.set(projectId, result);
  const clear = () => {
    if (projects.get(projectId) === result) projects.delete(projectId);
  };
  void result.then(clear, clear);
  return result;
};

export const assignDeviceAutomation = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  input: { scheduleId: string; deviceId: string },
  now = new Date(),
) =>
  serializeAutomationChange(deps, projectId, async () => {
    const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
    const identity = await scheduleIdentity(deps, projectId, input.scheduleId, snapshot);
    input = { ...input, scheduleId: identity.scheduleId };
    const schedule = snapshot.runtime.schedules.find((schedule) => schedule.id === input.scheduleId);
    if (!schedule) throw new Error("Automation not found.");
    const preferences = await deps.extensionAutomationPreferencesService.list(projectId);
    const instanceId = instanceIdsByExtensionId(snapshot.enabledSources).get(schedule.extensionId);
    const definition = deviceAutomationSchema.parse({
      ...input,
      enabled: isAutomationEnabled(schedule, instanceId, preferences),
      startsAt: now.toISOString(),
    });
    await changeDeviceAutomations(deps, projectId, identity, async (assignment) => {
      if (assignment.exists) throw new Error("This automation is already assigned to a device.");
      await assignment.save(definition);
    });
    return definition;
  });

export const setDeviceAutomationEnabled = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  input: { scheduleId: string; instanceId: string; enabled: boolean },
) => {
  const identity = await scheduleIdentity(deps, projectId, input.scheduleId);
  const { scheduleId } = identity;
  const { instanceId, enabled } = input;
  // Preferences and assignments share a local queue without nesting database transactions.
  return serializeAutomationChange(deps, projectId, async () => {
    const assigned = await changeDeviceAutomations(deps, projectId, identity, async (assignment) => {
      if (!assignment.value) return null;
      const next = { ...assignment.value, scheduleId, enabled };
      await assignment.save(next);
      return next;
    });
    if (!assigned) {
      const matches = (await deps.extensionAutomationPreferencesService.list(projectId)).filter(
        (row) =>
          row.extension_instance_id === instanceId && [identity.recordId, scheduleId].includes(row.automation_id),
      );
      if (new Set(matches.map((row) => row.enabled)).size > 1)
        throw new Error(`Conflicting automation preferences: ${scheduleId}`);
      for (const id of matches.length ? matches.map((row) => row.automation_id) : [scheduleId])
        await deps.extensionAutomationPreferencesService.set({
          project_id: projectId,
          extension_instance_id: instanceId,
          automation_id: id,
          enabled,
        });
    }
    return assigned;
  });
};
