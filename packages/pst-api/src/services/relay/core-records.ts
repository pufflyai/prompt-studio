import type { LiveConnection } from "pst-sync/relay";
import { createDocumentRelayConnection } from "pst-sync/relay";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { legacyStorage } from "../../features/legacy-storage";
import { createExtensionDocumentSync } from "./documents";
import type { RelayWorkbench } from "./runtime";

// Core-owned records sync independently of extension enablement, including their assets.
export const startCoreRecordSync = (input: {
  ownerId: string;
  privateSpace?: boolean;
  readOnly?: boolean;
  live?: LiveConnection;
  config: RelayWorkbench;
  deps: ExtensionsRouteDeps;
  access: () => Promise<{ token: string; expiresAt: string }>;
  signal: AbortSignal;
  statusChanged: () => void;
}) => {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, input.signal]);
  const owner = { workbenchId: input.config.workbenchId, extensionId: input.ownerId };
  const documents = createExtensionDocumentSync({
    ...input,
    canWrite: input.readOnly ? async () => false : undefined,
    owner,
    subscribe: (space, id) => connection.subscribe(space, id),
  });
  const connection = createDocumentRelayConnection({
    live: input.live,
    origin: input.config.relayOrigin,
    projectId: owner.workbenchId,
    signal,
    access: input.access,
    acceptsChange: documents.acceptsChange,
    synchronizeChanged: documents.synchronizeChanged,
    synchronizeDocument: documents.synchronizeDocument,
    synchronize: documents.synchronize,
    onStatusChange: input.statusChanged,
  });
  const stop = legacyStorage(input.deps).watch((changed) => {
    if (changed.workbenchId === owner.workbenchId && changed.extensionId === owner.extensionId) {
      connection.wake();
      input.statusChanged();
    }
  });
  return {
    wake: connection.wake,
    wakeDocument: connection.wakeDocument,
    retry: connection.retry,
    prepareRetry: connection.prepareRetry,
    restart: connection.restart,
    done: connection.done.finally(() => {
      stop();
      return documents.close();
    }),
    status: async () => ({ ...(await documents.status()), ...connection.status() }),
    close: () => controller.abort(),
  };
};
