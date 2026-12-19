import { openStore, Replica } from "pstdio-records";
import {
  createRecordsAssetReferences,
  type RecordsAssetTransport,
  readRemote,
  validateAssetDescriptors,
} from "pstdio-records-sync";
import { createDocumentRelay } from "pstdio-sync/relay";
import type { RecordsService } from "../records/types";
import { createNativeRelayAccess, fetchNativeSyncSpaces } from "./native-relay-access";
import type { RelayWorkbench } from "./runtime";

/** A probe exposes only the core project strings; unrelated records/asset bytes never leave this function. */
export const readRecordsProjectInfo = async (config: RelayWorkbench, signal: AbortSignal) => {
  const access = createNativeRelayAccess({ ...config, signal });
  const lease = await access();
  const attempt = AbortSignal.any([signal, AbortSignal.timeout(Math.max(0, Date.parse(lease.expiresAt) - Date.now()))]);
  const { project: space } = await fetchNativeSyncSpaces({
    ...config,
    credential: config.renewalGrant,
    signal: attempt,
  });
  const documentId = await space.documentId("records-v2");
  const store = openStore({ path: ":memory:", schema: { "core/project": {} } });
  const references = createRecordsAssetReferences(store);
  const forbidden = async () => {
    throw new Error("Project discovery is read-only");
  };
  // Discovery needs canonical ordering of all records, but exposes no file-backed record capability.
  const metadata: RecordsAssetTransport = {
    prepare: forbidden,
    async ingest(uses, values) {
      await references.remember(validateAssetDescriptors(uses, values));
    },
    missing: forbidden,
    ensureLocal: forbidden,
    ensureUploaded: forbidden,
    close: async () => {},
  };
  try {
    const replica = new Replica({ store, device: config.environmentId, schema: store.schema });
    await readRemote({
      replica,
      space,
      documentId,
      origin: config.relayOrigin,
      signal: attempt,
      readOnly: true,
      assets: metadata,
      relay: createDocumentRelay({
        origin: config.relayOrigin,
        space,
        documentId,
        signal: attempt,
        token: async () => (await access()).token,
        protocolVersion: 2,
        documentFormat: 2,
      }),
    });
    if (replica.meta().quarantined.length) throw new Error("Project discovery has unreadable canonical history");
    const value = store.get("core:project", "core/project")?.val ?? {};
    return {
      storage: "records" as const,
      info: {
        name: typeof value.name === "string" ? value.name : undefined,
        gitRemote: typeof value.gitRemote === "string" ? value.gitRemote : undefined,
        ...(typeof value.composition === "string" && { composition: value.composition }),
      },
      async initialize(records: RecordsService, ownerSignal: AbortSignal) {
        const access = createNativeRelayAccess({ ...config, signal: ownerSignal });
        const { project } = await fetchNativeSyncSpaces({
          ...config,
          credential: config.renewalGrant,
          signal: ownerSignal,
        });
        const connection = await records.connectSpace({
          projectId: config.workbenchId,
          syncSpace: project,
          origin: config.relayOrigin,
          access,
          signal: ownerSignal,
        });
        try {
          await connection.synchronize();
          const status = connection.status();
          if (!status.downloaded || status.needsAttention || status.pending)
            throw new Error("Project Records bootstrap is incomplete");
        } finally {
          await connection.disconnect();
        }
      },
    };
  } finally {
    store.close();
  }
};
