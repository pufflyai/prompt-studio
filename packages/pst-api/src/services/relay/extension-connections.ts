import { legacyStorage } from "../../features/legacy-storage";
import { legacyCloudOwners } from "../legacy-cloud-owners";
import { startCoreRecordSync } from "./core-records";
import type { RelayDeps } from "./deps";
import { extensionOwnerContextKey, startRelayExtension } from "./extension-owner";
import { legacyProjectInfo } from "./legacy-project-info";
import type { RelayWorkbench } from "./runtime";
import { drainOwnerStarts } from "./workbench-updates";

export type ExtensionConnection =
  | Awaited<ReturnType<typeof startRelayExtension>>
  | (ReturnType<typeof startCoreRecordSync> & {
      owner: { workbenchId: string; extensionId: string };
      contextKey: string;
      resumeArtifactWatches: undefined;
    });
type CoreConnection = Omit<Parameters<typeof startCoreRecordSync>[0], "ownerId">;
const downloadOnly = "download-only";
const connectionKey = (projectId: string, extensionId: string) => JSON.stringify([projectId, extensionId]);

export const createRelayExtensionConnections = (input: {
  deps: RelayDeps;
  core(config: RelayWorkbench): CoreConnection;
  publishedIds(projectId: string): string[];
  isCurrent(config: RelayWorkbench): boolean;
}) => {
  const { deps, core, isCurrent } = input;
  const connections = new Map<string, ExtensionConnection>();

  const stop = async (key: string, connection: ExtensionConnection) => {
    try {
      connection.close();
      await connection.done;
    } finally {
      if (connections.get(key) === connection) connections.delete(key);
    }
  };

  const inventory = async (projectId: string) => {
    const [info, enabled] = await Promise.all([
      legacyProjectInfo(deps).read(projectId),
      deps.extensionService.listEnabledSourcesForProject(projectId),
    ]);
    const announced = new Set(info.dataOwners);
    const ids = new Set([
      ...(info.dataOwnerInventoryComplete ? [] : legacyCloudOwners),
      ...announced,
      ...input.publishedIds(projectId),
    ]);
    const owners = new Map([...ids].map((id) => [id, id]));
    for (const { installedSource } of enabled) owners.set(installedSource.extension_id, installedSource.display_name);
    return { owners, enabled, announced };
  };

  const ensureDownload = (config: RelayWorkbench, extensionId: string) => {
    const { workbenchId } = config;
    const key = connectionKey(workbenchId, extensionId);
    if (connections.has(key)) return;
    connections.set(key, {
      ...startCoreRecordSync({ ...core(config), ownerId: extensionId, readOnly: true }),
      owner: { workbenchId, extensionId },
      contextKey: downloadOnly,
      resumeArtifactWatches: undefined,
    });
  };

  const ensureActive = async (config: RelayWorkbench, context: Parameters<typeof extensionOwnerContextKey>[0]) => {
    if (!isCurrent(config)) return;
    const { source, snapshot, workspace } = context;
    const extensionId = source.installedSource.extension_id;
    const key = connectionKey(config.workbenchId, extensionId);
    ensureDownload(config, extensionId);
    const current = connections.get(key)!;
    if (current.contextKey !== downloadOnly) {
      const files = workspace?.provider_capabilities_json?.files;
      if (workspace && (!files || files === "write")) current.resumeArtifactWatches?.();
      return;
    }
    let replacing = false;
    const connection = await startRelayExtension({
      ...core(config),
      deps,
      source,
      snapshot,
      contextKey: extensionOwnerContextKey(context),
      // Keep the reader during preparation, then drain it before the writer starts.
      // Its map entry reserves this slot against concurrent download refreshes.
      beforeStart: async () => {
        replacing = true;
        current.close();
        await current.done;
        if (!isCurrent(config)) throw new Error("Project connection changed during setup");
      },
    }).catch((error: unknown) => {
      if (replacing && connections.get(key) === current) connections.delete(key);
      if (isCurrent(config)) ensureDownload(config, extensionId);
      throw error;
    });
    if (isCurrent(config)) connections.set(key, connection);
    else {
      connection.close();
      await connection.done;
    }
  };

  const withdrawObsolete = async (workbenchId: string, desired: ReadonlyMap<string, string>) => {
    const obsolete = [...connections].filter(
      ([, connection]) =>
        connection.owner.workbenchId === workbenchId &&
        connection.contextKey !== desired.get(connection.owner.extensionId) &&
        (connection.contextKey !== downloadOnly || !desired.has(connection.owner.extensionId)),
    );
    await Promise.all(obsolete.map(([key, connection]) => stop(key, connection)));
  };

  const download = async (config: RelayWorkbench, onReaders: (owners: Map<string, string>) => void) => {
    const { workbenchId } = config;
    const [{ owners, enabled, announced }, stored] = await Promise.all([
      inventory(workbenchId),
      legacyStorage(deps).storedProjectExtensions(workbenchId),
    ]);
    for (const id of stored) if (!owners.has(id)) owners.set(id, id);
    if (!isCurrent(config)) return;
    // Document transport can start while the extension runtime is still preparing its sources.
    for (const id of owners.keys()) ensureDownload(config, id);
    onReaders(owners);
    const localIds = [...new Set([...stored, ...enabled.map(({ installedSource }) => installedSource.extension_id)])];
    if (localIds.some((id) => !announced.has(id)))
      await legacyProjectInfo(deps).write(workbenchId, { dataOwners: localIds });
  };

  const activate = async (config: RelayWorkbench, latestOwners: () => Map<string, string>) => {
    const { workbenchId } = config;
    const snapshot = await deps.extensionRuntimeCatalog.get(workbenchId);
    if (!isCurrent(config)) return;
    const workspace = await deps.workspaceService.getDefault(workbenchId);
    if (!isCurrent(config)) return;
    // A refresh may have started more readers while the catalog was loading.
    const desired = new Map([...latestOwners().keys()].map((id) => [id, downloadOnly]));
    for (const source of snapshot.enabledSources) {
      desired.set(source.installedSource.extension_id, extensionOwnerContextKey({ source, snapshot, workspace }));
    }
    await withdrawObsolete(workbenchId, desired);
    if (!isCurrent(config)) return;
    [...desired.entries()]
      .filter(([, kind]) => kind === downloadOnly)
      .forEach(([id]) => {
        ensureDownload(config, id);
      });

    await drainOwnerStarts(
      snapshot.enabledSources.map((source) => ensureActive(config, { source, snapshot, workspace })),
    );
  };

  return {
    connections,
    stop,
    readOwners: async (projectId: string) => {
      const { owners, enabled } = await inventory(projectId);
      // A completed download cannot certify uploads until the enabled owner has a writer.
      const awaitingWriter = enabled.some(({ installedSource }) => {
        const connection = connections.get(connectionKey(projectId, installedSource.extension_id));
        return !connection || connection.contextKey === downloadOnly;
      });
      return { owners, awaitingWriter };
    },
    download,
    activate,
  };
};
