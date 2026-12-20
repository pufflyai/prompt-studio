import { canonicalExtensionId, type ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import { z } from "zod";
import { apiLogger } from "../../lib/logger";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { provisionProjectWorkspaces } from "../workspaces/provision-coordinator";
import type { ExtensionsRouteDeps } from "./deps";
import { blocksActivation } from "./extension-diagnostics";
import { compatibilityError } from "./project-extension-instance";
import {
  ExtensionRuntimeLoadFailedError,
  type ProjectExtensionRuntimeSnapshot,
  resolveEnabledSourceForRecord,
} from "./project-extension-runtime-snapshot";
import { canonicalSourcePath } from "./project-extension-runtime-sources";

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

// A reload can still be replacing indexes or be superseded by the next invalidation when the
// upgrade registers its source. Check a few settled reloads before reporting a failure.
const ACTIVATION_ATTEMPTS = 3;
const ACTIVATION_RETRY_MS = 500;

const owner = (projectId: string) => ({ scope: "project" as const, scope_id: projectId, extension_id: "pstdio" });
const refreshing = new Set<string>();
const keyPrefix = "extension-upgrade-activation:";
const keyFor = (projectId: string, instanceId: string) => ({ ...owner(projectId), key: keyPrefix + instanceId });

export const extensionSourceKey = (source: Source) =>
  JSON.stringify([source.id, source.source_path, source.source_hash, source.source_ref]);

const parseRecord = (record: unknown) => activationRecord.safeParse(record).data;

const isPending = (current: Instance, extensionApiMode: ExtensionApiMode, record?: ActivationRecord) => {
  if (!current.instance.enabled || !record || refreshing.has(record.operation)) return false;
  const installed = current.installedSource;
  const source = extensionSourceKey(installed);
  if (record.stage === "registered") return record.source === source;
  if (record.source === source) return false;
  // Discovery can fill in a missing hash for an incompatible Git source. An upgrade registers a compatible manifest.
  if (
    installed.source_kind !== "git" ||
    !parseExtensionSourceRef(installed.source_ref) ||
    !compatibilityError(installed, { extensionApiMode })
  )
    return true;
  return record.source !== extensionSourceKey({ ...installed, source_hash: null });
};

export const pendingUpgradeActivation = async (deps: ExtensionsRouteDeps, projectId: string, current: Instance) => {
  const stored = await deps.preferencesDBService.get(keyFor(projectId, current.instance.id));
  const pending = parseRecord(stored?.value);
  return isPending(current, deps.extensionApiMode, pending) ? pending : undefined;
};

export const listPendingUpgradeActivations = async (deps: ExtensionsRouteDeps, projectId: string) => {
  const rows = await deps.preferencesDBService.list(owner(projectId));
  const pending = new Map(
    rows
      .filter(({ key }) => key.startsWith(keyPrefix))
      .map(({ key, value }) => [key.slice(keyPrefix.length), parseRecord(value)] as const),
  );
  return (instance: Instance) => isPending(instance, deps.extensionApiMode, pending.get(instance.instance.id));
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

export const isUpgradeActivated = (snapshot: ProjectExtensionRuntimeSnapshot | null, current: Instance) => {
  if (!snapshot || snapshot.stale) return false;
  const extensionId = canonicalExtensionId(current.installedSource.extension_id);
  const loaded = snapshot.runtime.extensions.find(({ id }) => id === extensionId);
  if (!loaded) return false;
  const owner = resolveEnabledSourceForRecord(loaded.sourcePath, snapshot.enabledSources, snapshot.runtime.extensions);
  const targetSelected =
    owner?.instance.id === current.instance.id &&
    extensionSourceKey(owner.installedSource) === extensionSourceKey(current.installedSource) &&
    (!current.installedSource.version || current.installedSource.version === loaded.version);
  const diagnosticForTarget = snapshot.runtime.diagnostics.filter(
    ({ extensionId: diagnosticExtension }) =>
      diagnosticExtension && canonicalExtensionId(diagnosticExtension) === extensionId,
  );
  const targetOverridden =
    owner &&
    snapshot.enabledSources.some(
      ({ instance, installedSource }) =>
        instance.id === current.instance.id &&
        extensionSourceKey(installedSource) === extensionSourceKey(current.installedSource),
    ) &&
    diagnosticForTarget.some(
      ({ code, metadata }) =>
        code === "extension_overridden_by_local" &&
        typeof metadata?.packagePath === "string" &&
        canonicalSourcePath(metadata.packagePath) === canonicalSourcePath(current.installedSource.source_path),
    );
  return Boolean(targetSelected || targetOverridden) && !diagnosticForTarget.some(blocksActivation);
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
  const settle = () =>
    deps.extensionRuntimeCatalog.ensureReady(projectId).catch((error: unknown) => {
      if (error instanceof ExtensionRuntimeLoadFailedError) return error;
      throw error;
    });
  let ready = await settle();
  const activated = () => !(ready instanceof Error) && isUpgradeActivated(ready, current);
  for (let attempt = 1; !activated() && attempt < ACTIVATION_ATTEMPTS; attempt++) {
    await Bun.sleep(ACTIVATION_RETRY_MS);
    ready = await settle();
  }
  if (ready instanceof Error) throw ready;
  if (!isUpgradeActivated(ready, current))
    throw new ExtensionRuntimeLoadFailedError(
      projectId,
      deps.extensionRuntimeCatalog.latestLoadError(projectId) ??
        new Error(ready.stale?.message ?? "The requested source was not published."),
    );

  const clearRecord = async () => {
    const latest = parseRecord((await deps.preferencesDBService.get(key))?.value);
    if (latest?.operation === operation) await deps.preferencesDBService.remove(key);
  };
  if (!pending.workspaceRefresh) {
    await clearRecord();
    return;
  }
  const attached = await deps.extensionService.getProjectExtensionInstance(projectId, current.instance.id);
  if (!attached?.instance.enabled || extensionSourceKey(attached.installedSource) !== pending.source) {
    await clearRecord();
    return;
  }
  refreshing.add(operation);
  void provisionProjectWorkspaces(deps, projectId)
    .then(async () => {
      const currentWorkspaces = await deps.workspaceService.list(projectId);
      const setupFailed = currentWorkspaces.some(
        ({ execution_kind, archived, deleted_at, provider_state, root_path, setup_error }) =>
          execution_kind === "local" &&
          !archived &&
          !deleted_at &&
          provider_state === "ready" &&
          root_path &&
          setup_error,
      );
      if (!setupFailed) await clearRecord();
    })
    .catch((err) => apiLogger.warn({ err, project_id: projectId }, "Workspace setup failed after extension activation"))
    .finally(() => refreshing.delete(operation));
};
