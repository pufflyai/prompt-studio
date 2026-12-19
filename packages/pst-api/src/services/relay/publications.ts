import type { LiveConnection, RelayAccess } from "pstdio-sync/relay";
import { createDocumentRelayConnection } from "pstdio-sync/relay";
import { canonicalJson } from "pstdio-sync-contracts";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { openPublishedCatalog, publishedOwner } from "../../features/extensions/publication/catalog";
import { createExtensionDocumentSync } from "./documents";
import { createPublishedToolActivation } from "./published-tool-activation";
import { createRelayFailureLog } from "./relay-failure-log";
import type { RelayWorkbench } from "./runtime";

/** The extension set syncs before any extension is installed on a new device. */
export const startPublishedExtensions = (input: {
  live?: LiveConnection;
  config: RelayWorkbench;
  deps: ExtensionsRouteDeps;
  signal: AbortSignal;
  access: () => Promise<RelayAccess>;
  statusChanged?: () => void;
  inventoryChanged?: () => void;
}) => {
  const { config, deps } = input;
  if (deps.extensionApiMode?.storage === "records")
    throw new Error("Legacy publication document sync cannot open a Records provider");
  const owner = publishedOwner(config.workbenchId);
  const controller = new AbortController();
  const signal = AbortSignal.any([input.signal, controller.signal]);
  const access = async () => {
    signal.throwIfAborted();
    const cancelled = Promise.withResolvers<never>();
    const abort = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([input.access(), cancelled.promise]);
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
  const documents = createExtensionDocumentSync({
    config,
    owner,
    deps,
    access,
    canWrite: async () => !config.userId || config.userId === config.accountId || (await access()).canPublish === true,
    subscribe: (space, id) => connection.subscribe(space, id),
    statusChanged: input.statusChanged,
  });
  let publishedIds: string[] = [];
  let requiredIds: string[] = [];
  let inventoryKnown = false;
  const activation = createPublishedToolActivation({
    deps,
    projectId: config.workbenchId,
    signal,
    changed: input.statusChanged,
    requiredOwners(next) {
      if (canonicalJson(next) === canonicalJson(requiredIds)) return;
      requiredIds = next;
      input.inventoryChanged?.();
    },
  });
  const logFailure = createRelayFailureLog();
  const connection = createDocumentRelayConnection({
    live: input.live,
    origin: config.relayOrigin,
    projectId: config.workbenchId,
    access,
    signal,
    acceptsChange: documents.acceptsChange,
    synchronizeChanged: documents.synchronizeChanged,
    synchronize: async (attemptSignal) => {
      await documents.synchronize(attemptSignal);
      const catalog = await openPublishedCatalog(deps, config.workbenchId, attemptSignal);
      if (catalog.storage !== "legacy") throw new Error("Legacy publication transport requires its isolated catalog");
      const { ownerIds, revisions } = await catalog.transportInventory();
      if (canonicalJson(publishedIds) !== canonicalJson(ownerIds)) {
        publishedIds = ownerIds;
        input.inventoryChanged?.();
      }
      inventoryKnown = true;
      activation.select(canonicalJson(revisions));
      input.statusChanged?.();
    },
    onStatusChange: input.statusChanged,
    onError: (error) =>
      logFailure(
        { err: error, event: "relay.publication.failed", workbenchId: config.workbenchId },
        "Extension set sync will retry",
      ),
  });
  return {
    owner,
    ownerIds: () => [...new Set([...publishedIds, ...requiredIds])],
    toolSetup: activation.status,
    restart() {
      activation.retry();
      return connection.restart();
    },
    retry() {
      activation.retry();
      return connection.retry();
    },
    prepareRetry: connection.prepareRetry,
    wake: connection.wake,
    done: connection.done.finally(async () => {
      await Promise.all([activation.done(), documents.close()]);
    }),
    status: async () => {
      const current = await documents.status();
      return {
        ...current,
        firstDownloaded: inventoryKnown && current.firstDownloaded,
        downloaded: inventoryKnown && current.downloaded,
        ...connection.status(),
      };
    },
    close: () => controller.abort(),
  };
};
