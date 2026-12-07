import { createDocumentRelay, retireRelayDocument } from "pstdio-sync/relay";
import { apiLogger } from "../../lib/logger";
import { fetchNativeSyncSpaces } from "./native-relay-access";
import type { RelayWorkbench } from "./runtime";

/** The private catalog that pstdio 0.47 to 0.50 kept for Cloud folder copies. */
const folderCopyCatalogName = JSON.stringify(["pstdio.folder-recovery", "catalog-v1"]);

/**
 * Folder copies were removed, but each project's private catalog still references their
 * encrypted folder chunks, which can include `.env` files and `.git`. Emptying the catalog
 * lets relay cleanup reclaim them after its grace period. One pass per project and start;
 * a failed pass runs again on the next start.
 */
export const retireFolderCopies = (input: {
  config: RelayWorkbench;
  access: () => Promise<{ token: string; expiresAt: string }>;
  signal: AbortSignal;
}) => {
  const { config } = input;
  const controller = new AbortController();
  const signal = AbortSignal.any([input.signal, controller.signal]);
  const run = async () => {
    const { personal } = await fetchNativeSyncSpaces({ ...config, credential: config.renewalGrant, signal });
    const documentId = await personal.documentId(folderCopyCatalogName);
    const relay = createDocumentRelay({
      origin: config.relayOrigin,
      space: personal,
      documentId,
      signal,
      token: async () => (await input.access()).token,
    });
    return retireRelayDocument({ space: personal, documentId, relay });
  };
  return {
    done: run()
      .then((result) => {
        if (result === "busy")
          apiLogger.warn(
            { event: "relay.folder-copies.retirement-busy", workbenchId: config.workbenchId },
            "Another device still writes old Cloud folder copies; removal runs again on the next start",
          );
      })
      .catch(() => {
        if (signal.aborted) return;
        apiLogger.warn(
          { event: "relay.folder-copies.retirement-failed", workbenchId: config.workbenchId },
          "Removing old Cloud folder copies failed and runs again on the next start",
        );
      }),
    close: () => controller.abort(),
  };
};
