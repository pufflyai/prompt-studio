import { scheduleProjectWorkspaceProvisioning } from "../workspaces/provision-coordinator";
import type { ExtensionsRouteDeps } from "./deps";
import { ExtensionRuntimeLoadFailedError } from "./project-extension-runtime-snapshot";

type Instance = NonNullable<
  Awaited<ReturnType<ExtensionsRouteDeps["extensionService"]["getProjectExtensionInstance"]>>
>;
type Source = Instance["installedSource"];
type Pending = { source: string; workspaceRefresh: boolean };
const recoveries = new WeakMap<ExtensionsRouteDeps["extensionRuntimeCatalog"], Map<string, Pending>>();
const recoveryKey = (projectId: string, instanceId: string) => JSON.stringify([projectId, instanceId]);

export const extensionSourceKey = (source: Source) =>
  JSON.stringify([source.id, source.source_path, source.source_hash, source.source_ref]);

const activationRecoveries = (deps: ExtensionsRouteDeps) => {
  let recoverable = recoveries.get(deps.extensionRuntimeCatalog);
  if (!recoverable) {
    recoverable = new Map();
    recoveries.set(deps.extensionRuntimeCatalog, recoverable);
  }
  return recoverable;
};

export const pendingUpgradeActivation = (deps: ExtensionsRouteDeps, projectId: string, current: Instance) => {
  if (!current.instance.enabled) return;
  const pending = recoveries.get(deps.extensionRuntimeCatalog)?.get(recoveryKey(projectId, current.instance.id));
  if (pending?.source === extensionSourceKey(current.installedSource)) return pending;
};

export const completeUpgradeActivation = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  current: Instance,
  needsWorkspaceRefresh: boolean,
) => {
  const recoverable = activationRecoveries(deps);
  const key = recoveryKey(projectId, current.instance.id);
  if (!current.instance.enabled) {
    recoverable.delete(key);
    return;
  }
  const pending = { source: extensionSourceKey(current.installedSource), workspaceRefresh: needsWorkspaceRefresh };
  recoverable.set(key, pending);
  const snapshot = await deps.extensionRuntimeCatalog.ensureReady(projectId);
  const fault = snapshot.runtime.diagnostics.find(
    ({ severity, extensionId }) => severity === "error" && extensionId === current.installedSource.extension_id,
  );
  if (snapshot.stale || fault) throw new ExtensionRuntimeLoadFailedError(projectId, fault?.message);
  // A concurrent disable or source selection owns any later provisioning.
  const attached = await deps.extensionService.getProjectExtensionInstance(projectId, current.instance.id);
  if (recoverable.get(key) !== pending) return;
  recoverable.delete(key);
  if (
    pending.workspaceRefresh &&
    attached?.instance.enabled &&
    extensionSourceKey(attached.installedSource) === pending.source
  )
    scheduleProjectWorkspaceProvisioning(deps, projectId);
};
