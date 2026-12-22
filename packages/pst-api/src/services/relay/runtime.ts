import { projectInfoDocumentId } from "pst-sync/records";
import type { LiveConnection } from "pst-sync/relay";
import { ProjectUpgradedError } from "pst-sync/relay";
import { resourceActivityOwnerId } from "../../features/activity/resource-activity-store";
import { seenOwnerId } from "../../features/activity/resource-seen";
import { publishedExtensionsId } from "../../features/extensions/publication/catalog";
import { legacyStorage } from "../../features/legacy-storage";
import { apiLogger } from "../../lib/logger";
import { AccountRequestError } from "../account/native-account";
import { signedInIdentity } from "../account/native-store";
import { startAutomationSync } from "./automations";
import { startCoreDocumentSync } from "./core-documents";
import { startCoreRecordSync } from "./core-records";
import type { RelayDeps } from "./deps";
import { createDeviceCommandCaller } from "./device-command-call";
import { startDeviceCommands } from "./device-commands";
import { createRelayExtensionConnections, type ExtensionConnection } from "./extension-connections";
import { retireFolderCopies } from "./folder-copy-retirement";
import { legacyBridge } from "./legacy-bridge";
import { legacyProjectInfo } from "./legacy-project-info";
import { startRelayPersonalHistory } from "./personal";
import { projectOwnerProgress, readOwnerStatus } from "./project-owner-progress";
import { createProjectSyncRetry } from "./project-sync-retry";
import { startPublishedExtensions } from "./publications";
import { startRecordsRelayRuntime } from "./records-runtime";
import { createStorageChangeAnnouncer } from "./storage-changes";
import { createWorkbenchConnections } from "./workbench-connections";
import { type createWorkbenchAccess, createWorkbenchUpdates } from "./workbench-updates";

export type RelayWorkbench = {
  accountId: string;
  userId?: string;
  grantId?: string;
  workbenchId: string;
  environmentId: string;
  relayOrigin: string;
  managerOrigin: string;
  renewalGrant: string;
};

const assertLiveAvailable = (channel?: LiveConnection) => {
  if (channel?.status().protocolUnsupported)
    throw new AccountRequestError(
      "Update Prompt Studio or the relay to continue Cloud sync: the live channel version is unsupported.",
    );
  if (channel?.status().controlRefused)
    throw new AccountRequestError(
      "The relay's rate limits prevent Cloud subscriptions. Ask its operator to enable live requests, then reconnect Cloud.",
    );
};

const watchNativeSources = (deps: RelayDeps, connections: Map<string, ExtensionConnection>) =>
  deps.nativeDocuments.sources.watch((owner, name) => {
    connections.get(JSON.stringify([owner.workbenchId, owner.extensionId]))?.wakeDocument(name);
  });

const watchRuntimeChanges = (deps: RelayDeps, refresh: () => Promise<void>) =>
  deps.eventBus.subscribe((event) => {
    if (["extension_instances", "installed_extension_sources", "projects", "workspaces"].includes(event.table))
      void refresh();
  });

// `denied` runs when the manager rejects a device credential, for example after another device removed this one.
// `statusChanged` runs when a project's sync status may have changed. Read `status` to get the new value.
export interface RelayRuntimeInput {
  deps: RelayDeps;
  denied?: () => void;
  statusChanged?: (workbenchId: string) => void;
}

const createWorkbenchStatus =
  (input: {
    workbenches: Map<string, RelayWorkbench>;
    readOwners: ReturnType<typeof createRelayExtensionConnections>["readOwners"];
    toolSetup(id: string): ReturnType<ReturnType<typeof startPublishedExtensions>["toolSetup"]>;
    live: Map<string, LiveConnection>;
    coreOwners: { get(id: string): Parameters<typeof readOwnerStatus>[0] }[];
    connections: Map<string, ExtensionConnection>;
  }) =>
  async (id: string) => {
    assertLiveAvailable(input.live.get(id));
    const { owners: known, awaitingWriter } = await input.readOwners(id);
    const owners = [
      ...input.coreOwners.map((owner) => owner.get(id)),
      ...[...known.keys()].map((extensionId) => input.connections.get(JSON.stringify([id, extensionId]))),
    ];
    const progress = projectOwnerProgress(
      id,
      await Promise.all(owners.map(readOwnerStatus)),
      [...known.keys()],
      [...known.values()],
    );
    if (awaitingWriter && progress.state === "synced") progress.state = "waiting-to-sync";
    const config = input.workbenches.get(id);
    if (config && legacyBridge(config).upgraded()) {
      progress.state = "needs-attention";
      progress.offlineReady = false;
      const core = progress.sources[0];
      if (core) {
        core.error = new ProjectUpgradedError().message;
        core.canRetry = false;
      }
    }
    const toolSetup = input.toolSetup(id);
    return { ...progress, ...(toolSetup && { toolSetup }) };
  };

const privateChangesHandled = (
  config: RelayWorkbench,
  extensionId: string,
  origin: string | undefined,
  deps: RelayDeps,
) => {
  if (extensionId !== seenOwnerId(signedInIdentity(config))) return false;
  if (origin === "relay")
    deps.eventBus.emit("extension_events", "set", {
      id: crypto.randomUUID(),
      projectId: config.workbenchId,
      eventId: "pstdio.event.resource-seen-changed",
    });
  return true;
};

const createSeenConnections = (
  core: (config: RelayWorkbench) => Omit<Parameters<typeof startCoreRecordSync>[0], "ownerId">,
) =>
  createWorkbenchConnections((config) =>
    startCoreRecordSync({ ...core(config), ownerId: seenOwnerId(signedInIdentity(config)), privateSpace: true }),
  );

export const startRelayRuntime = async (input: RelayRuntimeInput) => {
  if (input.deps.extensionApiMode.storage === "records") return startRecordsRelayRuntime(input);
  const workbenches = new Map<string, RelayWorkbench>();
  const access = new Map<string, ReturnType<typeof createWorkbenchAccess>>();
  const controller = new AbortController();
  const { deps } = input;
  const live = new Map<string, LiveConnection>();
  const core = (config: RelayWorkbench) => ({
    config,
    deps,
    access: access.get(config.workbenchId)!,
    live: live.get(config.workbenchId)!,
    signal: controller.signal,
    statusChanged: () => statusChanged(config.workbenchId),
  });
  const publications = createWorkbenchConnections((config) =>
    startPublishedExtensions({ ...core(config), inventoryChanged: () => void refresh() }),
  );
  const isCurrent = (config: RelayWorkbench) =>
    !controller.signal.aborted && workbenches.get(config.workbenchId) === config;
  const extensions = createRelayExtensionConnections({
    deps,
    core,
    publishedIds: (id) => publications.get(id)?.ownerIds() ?? [],
    isCurrent,
  });
  const { connections } = extensions;
  const automations = createWorkbenchConnections((config) => startAutomationSync(core(config)));
  const activity = createWorkbenchConnections((config) =>
    startCoreRecordSync({ ...core(config), ownerId: resourceActivityOwnerId }),
  );
  const seen = createSeenConnections(core);
  const personal = createWorkbenchConnections((config) => startRelayPersonalHistory(core(config)));
  const coreDocuments = createWorkbenchConnections((config) => startCoreDocumentSync(core(config)));
  const coreOwners = [coreDocuments, publications, automations, activity, seen, personal];
  const commands = createWorkbenchConnections((config) => startDeviceCommands(core(config)));
  const folderCopies = createWorkbenchConnections((config) => retireFolderCopies(core(config)));
  const lifecycleOwners = [...coreOwners, commands, folderCopies];
  let running: Promise<void> | undefined;
  let dirty = false;
  // Committed storage changes, local or downloaded, refresh the project's open views.
  const storageChanges = createStorageChangeAnnouncer(deps.eventBus);
  // Shutdown closes every connection. That is not a status change to announce.
  const statusChanged = (workbenchId: string) => {
    if (!controller.signal.aborted) input.statusChanged?.(workbenchId);
  };
  let retry: ReturnType<typeof setTimeout> | undefined;
  const retryDiscovery = (workbenchId: string) => {
    if (controller.signal.aborted) return;
    apiLogger.warn({ event: "relay.discovery.failed", workbenchId }, "Relay extension discovery will retry");
    if (!retry)
      retry = setTimeout(() => {
        retry = undefined;
        void refresh();
      }, 1000);
  };
  // Serialize catalog work per project. A stalled tool cannot hold other downloads or retries.
  const activations = new Map<RelayWorkbench, { owners: Map<string, string>; done: Promise<void> }>();
  const scheduleActivation = (config: RelayWorkbench, owners: Map<string, string>) => {
    const previous = activations.get(config);
    if (previous) {
      previous.owners = owners;
      return;
    }
    const job = { owners, done: Promise.resolve() };
    activations.set(config, job);
    job.done = (async () => {
      try {
        while (isCurrent(config)) {
          const started = job.owners;
          await extensions.activate(config, () => job.owners).catch(() => retryDiscovery(config.workbenchId));
          if (isCurrent(config)) statusChanged(config.workbenchId);
          if (job.owners === started) break;
        }
      } finally {
        activations.delete(config);
      }
    })();
  };
  const reconcile = async () => {
    for (const [workbenchId, config] of [...workbenches]) {
      if (!isCurrent(config)) continue;
      legacyBridge(config).onUpgrade(() => {
        if (!isCurrent(config)) return;
        statusChanged(workbenchId);
        for (const owner of [coreDocuments, publications, automations, activity, seen, folderCopies])
          owner.get(workbenchId)?.wake();
        void personal.get(workbenchId)?.retry();
        for (const connection of connections.values())
          if (connection.owner.workbenchId === workbenchId) connection.wake();
      });
      for (const owners of lifecycleOwners) owners.ensure(config);
      await extensions
        .download(config, (owners) => scheduleActivation(config, owners))
        .catch(() => retryDiscovery(workbenchId));
      statusChanged(workbenchId);
    }
  };
  const refresh = () => {
    dirty = true;
    if (!running)
      running = (async () => {
        try {
          while (dirty && !controller.signal.aborted) {
            dirty = false;
            await reconcile();
          }
        } finally {
          running = undefined;
        }
      })();
    return running;
  };
  const stopStorage = legacyStorage(deps).watch((owner, origin) => {
    const documentId = owner.documentId;
    const config = workbenches.get(owner.workbenchId);
    if (!config) return;
    if (privateChangesHandled(config, owner.extensionId, origin, deps)) return;
    if (owner.extensionId === publishedExtensionsId) {
      publications.get(owner.workbenchId)?.wake();
      statusChanged(owner.workbenchId);
      return;
    }
    storageChanges.changed(owner.workbenchId, owner);
    statusChanged(owner.workbenchId);
    // This owner's relay pass already owns these applied records. Views still
    // refresh, while genuinely local writes independently request another pass.
    if (origin === "relay") return;
    const connection = connections.get(JSON.stringify([owner.workbenchId, owner.extensionId]));
    if (connection) {
      if (documentId && documentId !== "records") connection.wakeDocument(documentId);
      else connection.wake();
    } else void refresh();
  });
  const stopCatalog = deps.extensionRuntimeCatalog.subscribeInvalidation(() => void refresh());
  const stopNativeSources = watchNativeSources(deps, connections);
  const stopEvents = watchRuntimeChanges(deps, refresh);
  const stopInventory = legacyProjectInfo(deps).watchChanges((event) => {
    if (event.documentId === projectInfoDocumentId && workbenches.has(event.workbenchId)) void refresh();
  });
  const updates = createWorkbenchUpdates({
    deps,
    workbenches,
    access,
    live,
    connections,
    lifecycleOwners,
    stopConnection: extensions.stop,
    signal: controller.signal,
    statusChanged,
    refresh,
    denied: input.denied,
    beforeUpdate: () => deps.personalHistoryService.refreshIdentity(),
  });
  await refresh();
  return {
    call: createDeviceCommandCaller(commands.get),
    retry: createProjectSyncRetry({
      refresh,
      owners: { core: coreDocuments, publications, automations, activity, seen, personal },
      extensions: connections,
    }),
    status: createWorkbenchStatus({
      workbenches,
      readOwners: extensions.readOwners,
      toolSetup: (id) => publications.get(id)?.toolSetup(),
      live,
      coreOwners,
      connections,
    }),
    update: updates.update,
    withdraw: updates.withdraw,
    async close() {
      stopStorage();
      stopCatalog();
      stopNativeSources();
      stopEvents();
      stopInventory();
      clearTimeout(retry);
      storageChanges.close();
      controller.abort();
      for (const owners of lifecycleOwners) owners.close();
      for (const connection of connections.values()) connection.close();
      await Promise.all([running, updates.done(), ...[...activations.values()].map((job) => job.done)]);
      for (const owners of lifecycleOwners) await owners.done();
      await Promise.all([...connections.values()].map((connection) => connection.done));
      await Promise.all([...live.values()].map((channel) => channel.done));
      live.clear();
    },
  };
};
export const connectAppRelay = async <T extends { deps: RelayDeps; close: () => Promise<void> }>(
  app: T,
  account: {
    denied: () => void;
    statusChanged: (workbenchId: string) => void;
    ready: (relay: Awaited<ReturnType<typeof startRelayRuntime>>) => Promise<void>;
  },
) => {
  const close = async (relay?: Awaited<ReturnType<typeof startRelayRuntime>>) => {
    // Stop launches synchronously. Relay and account shutdown can yield to
    // pending dispatches before the runtime drains the session queue.
    app.deps.sessionQueueLifecycle.beginHostShutdown();
    try {
      await relay?.close();
    } finally {
      await app.close();
    }
  };
  let relay: Awaited<ReturnType<typeof startRelayRuntime>> | undefined;
  try {
    relay = await startRelayRuntime({ deps: app.deps, denied: account.denied, statusChanged: account.statusChanged });
    await account.ready(relay);
  } catch (error) {
    await close(relay);
    throw error;
  }
  return { ...app, close: () => close(relay) };
};
