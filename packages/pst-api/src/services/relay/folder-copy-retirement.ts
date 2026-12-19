import {
  createDocumentRelay,
  createDocumentRelayConnection,
  type LiveConnection,
  retireRelayDocument,
} from "pstdio-sync/relay";
import { apiLogger } from "../../lib/logger";
import { legacyBridge } from "./legacy-bridge";
import { fetchNativeSyncSpaces } from "./native-relay-access";
import type { RelayWorkbench } from "./runtime";

/** The private catalog that pstdio 0.47 to 0.50 kept for Cloud folder copies. */
const folderCopyCatalogName = JSON.stringify(["pstdio.folder-recovery", "catalog-v1"]);

/**
 * Folder copies were removed, but each project's private catalog still references their
 * encrypted folder chunks, which can include `.env` files and `.git`. Emptying the catalog
 * lets relay cleanup reclaim them after its grace period. The pass waits for the project's
 * connection like other owners and retries until it succeeds once per start. A device still
 * running 0.50 republishes its catalog; the next start empties it again. Each device can only
 * empty its own account's catalog. Remove this owner once no supported version can still write one.
 */
export const retireFolderCopies = (input: {
  config: RelayWorkbench;
  access: () => Promise<{ token: string; expiresAt: string }>;
  live?: LiveConnection;
  signal: AbortSignal;
}) => {
  const { config } = input;
  const controller = new AbortController();
  const signal = AbortSignal.any([input.signal, controller.signal]);
  let retired = false;
  const connection = createDocumentRelayConnection({
    live: input.live,
    origin: config.relayOrigin,
    projectId: config.workbenchId,
    access: input.access,
    signal,
    // Only the start and reconnect passes matter; other documents' changes do not.
    acceptsChange: () => false,
    synchronize: async (attempt) => {
      if (retired && !legacyBridge(config).upgraded()) return;
      const { personal } = await fetchNativeSyncSpaces({ ...config, credential: config.renewalGrant, signal: attempt });
      const documentId = await personal.documentId(folderCopyCatalogName);
      const relay = createDocumentRelay({
        bridge: legacyBridge(config).document(personal.spaceOwner, documentId),
        origin: config.relayOrigin,
        space: personal,
        documentId,
        signal: attempt,
        token: async () => (await input.access()).token,
      });
      await retireRelayDocument({ space: personal, documentId, relay });
      retired = true;
    },
    onError: (error) =>
      apiLogger.warn(
        {
          event: "relay.folder-copies.retirement-failed",
          workbenchId: config.workbenchId,
          error: error instanceof Error ? error.message : String(error),
        },
        "Removing old Cloud folder copies will retry",
      ),
  });
  return {
    wake: connection.wake,
    done: connection.done,
    close: () => controller.abort(),
  };
};
