import { z } from "zod";
import { scheduleProjectWorkspaceProvisioning } from "../workspaces/provision-coordinator";
import type { ExtensionsRouteDeps } from "./deps";
import { ExtensionRuntimeLoadFailedError } from "./project-extension-runtime-snapshot";

type Instance = NonNullable<
  Awaited<ReturnType<ExtensionsRouteDeps["extensionService"]["getProjectExtensionInstance"]>>
>;
type Source = Instance["installedSource"];
const activationRecord = z.object({
  operation: z.string().uuid(),
  stage: z.enum(["preparing", "registered"]),
  source: z.string(),
  workspaceRefresh: z.boolean(),
});
type ActivationRecord = z.infer<typeof activationRecord>;

const owner = (projectId: string) => ({ scope: "project" as const, scope_id: projectId, extension_id: "pstdio" });
const keyPrefix = "extension-upgrade-activation:";
const keyFor = (projectId: string, instanceId: string) => ({ ...owner(projectId), key: keyPrefix + instanceId });

export const extensionSourceKey = (source: Source) =>
  JSON.stringify([source.id, source.source_path, source.source_hash, source.source_ref]);

const parseRecord = (record: unknown) => activationRecord.safeParse(record).data;

const isPending = (current: Instance, record?: ActivationRecord) => {
  if (!current.instance.enabled || !record) return false;
  const source = extensionSourceKey(current.installedSource);
  return record.stage === "registered" ? record.source === source : record.source !== source;
};

export const pendingUpgradeActivation = async (deps: ExtensionsRouteDeps, projectId: string, current: Instance) => {
  const stored = await deps.preferencesDBService.get(keyFor(projectId, current.instance.id));
  const pending = parseRecord(stored?.value);
  return isPending(current, pending) ? pending : undefined;
};

export const listPendingUpgradeActivations = async (deps: ExtensionsRouteDeps, projectId: string) => {
  const rows = await deps.preferencesDBService.list(owner(projectId));
  const pending = new Map(
    rows
      .filter(({ key }) => key.startsWith(keyPrefix))
      .map(({ key, value }) => [key.slice(keyPrefix.length), parseRecord(value)] as const),
  );
  return (instance: Instance) => isPending(instance, pending.get(instance.instance.id));
};

const writeRecord = (deps: ExtensionsRouteDeps, projectId: string, instanceId: string, value: ActivationRecord) =>
  deps.preferencesDBService.set({ ...keyFor(projectId, instanceId), project_id: projectId, sync: "device", value });

export const prepareUpgradeActivation = async (deps: ExtensionsRouteDeps, projectId: string, current: Instance) => {
  const pending: ActivationRecord = {
    operation: crypto.randomUUID(),
    stage: "preparing",
    source: extensionSourceKey(current.installedSource),
    // After an interruption we may no longer know what the old version contributed.
    workspaceRefresh: true,
  };
  await writeRecord(deps, projectId, current.instance.id, pending);
  return pending.operation;
};

export const completeUpgradeActivation = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  current: Instance,
  operation: string,
  needsWorkspaceRefresh: boolean,
) => {
  const key = keyFor(projectId, current.instance.id);
  if (!current.instance.enabled) {
    await deps.preferencesDBService.remove(key);
    return;
  }
  const pending: ActivationRecord = {
    operation,
    stage: "registered",
    source: extensionSourceKey(current.installedSource),
    workspaceRefresh: needsWorkspaceRefresh,
  };
  await writeRecord(deps, projectId, current.instance.id, pending);
  const snapshot = await deps.extensionRuntimeCatalog.ensureReady(projectId);
  const fault = snapshot.runtime.diagnostics.find(
    ({ severity, extensionId }) => severity === "error" && extensionId === current.installedSource.extension_id,
  );
  if (snapshot.stale || fault) throw new ExtensionRuntimeLoadFailedError(projectId, fault?.message);

  const attached = await deps.extensionService.getProjectExtensionInstance(projectId, current.instance.id);
  const latest = parseRecord((await deps.preferencesDBService.get(key))?.value);
  if (latest?.operation !== operation) return;
  if (
    pending.workspaceRefresh &&
    attached?.instance.enabled &&
    extensionSourceKey(attached.installedSource) === pending.source
  )
    scheduleProjectWorkspaceProvisioning(deps, projectId);
  await deps.preferencesDBService.remove(key);
};
