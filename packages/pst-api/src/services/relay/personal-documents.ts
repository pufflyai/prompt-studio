import type { DocumentStore, StorageOwner } from "pst-sync";
import type { SyncSpace } from "pst-sync/encryption";
import { createDocumentRelay, createDocumentSync, type DocumentRelay, type SubscribeDocument } from "pst-sync/relay";
import { personalIndexLogName } from "../personal-history/index-projection-sync";
import { createLogReceiver } from "../personal-history/log-receiver";
import { historyReferenceName } from "../personal-history/references";
import { documentProgress } from "./document-progress";
import { legacyBridge } from "./legacy-bridge";
import { fetchNativeSyncSpaces } from "./native-relay-access";
import type { createPersonalContext } from "./personal-context";
import { createSyncQuarantine } from "./quarantine";
import type { RelayWorkbench } from "./runtime";

export const createFrozenTranscriptVerifier = (context: ReturnType<typeof createPersonalContext>) => {
  const verified = new Set<string>();
  // Local sessions do not pass through the remote reader. Drain old-format copies to the
  // received-pages store without emitting the author's own messages a second time.
  const legacy = createLogReceiver({ files: context.files, namespace: context.namespace, received: () => {} });
  return async (space: SyncSpace, relay: (id: string) => DocumentRelay) => {
    if (!context.upgraded()) return;
    const writerId = await context.streams.writerId();
    for (const row of await context.history.readRecords("sessions")) {
      const id = String(row.id);
      const source = await context.history.logSource(id);
      const key = JSON.stringify([id, source.format]);
      if (source.writerId !== writerId || verified.has(key)) continue;
      if (source.format === "append-log-v1") {
        const stream = await context.streams.open(id, writerId, space, relay);
        await stream.sync.finishFrozen();
      } else {
        await legacy.read([id], space, relay);
      }
      verified.add(key);
    }
  };
};

/** The small index and shared pointers use CRDTs. Team sync binds their keys to one attempt. */
export const createPersonalDocuments = (input: {
  config: RelayWorkbench;
  context: ReturnType<typeof createPersonalContext>;
  signal: AbortSignal;
  access: () => Promise<{ token: string; expiresAt: string }>;
  subscribe: SubscribeDocument;
  progress?: Parameters<typeof createDocumentRelay>[0]["progress"];
}) => {
  const { config, context } = input;
  let requestSignal = input.signal;
  let keysFor: AbortSignal | undefined;
  const teamAttempts = new WeakMap<SyncSpace, AbortSignal>();
  let keyRevision = 0;
  let preparedRevision = -1;
  let spaces: Awaited<ReturnType<typeof fetchNativeSyncSpaces>> | undefined;
  let records: ReturnType<typeof createDocumentSync> | undefined;
  let shared: ReturnType<typeof createDocumentSync> | undefined;
  let ids: string[] = [];
  const changed = new Set<string>();
  let allIndexes = true;
  let downloaded = false;
  const knownIndexes = new Set<string>();
  const verifyOwnLogs = createFrozenTranscriptVerifier(context);
  const relayFor = (space: SyncSpace, subscribe?: SubscribeDocument) => {
    const attempt = teamAttempts.get(space);
    return (documentId: string) =>
      createDocumentRelay({
        bridge: legacyBridge(config).document(space.spaceOwner, documentId),
        subscribe,
        origin: config.relayOrigin,
        space,
        documentId,
        get signal() {
          return attempt ?? requestSignal;
        },
        token: async () => {
          attempt?.throwIfAborted();
          const access = await input.access();
          attempt?.throwIfAborted();
          return access.token;
        },
        progress: input.progress,
      });
  };
  const syncFor = (owner: StorageOwner, store: DocumentStore, space: SyncSpace, documentId: string) =>
    createDocumentSync({
      owner,
      store,
      space,
      documentId,
      relay: relayFor(space, input.subscribe)(documentId),
      checkpoint: legacyBridge(config).checkpoint(space.spaceOwner, documentId),
      quarantine: createSyncQuarantine({ accountId: config.accountId, projectId: config.workbenchId, documentId }),
    });
  const close = () => {
    records?.close();
    shared?.close();
  };
  const currentSpace = () =>
    preparedRevision === keyRevision && !(config.userId && keysFor?.aborted) ? spaces?.personal : undefined;
  return {
    relayFor,
    close,
    bindLiveSend<Message>(send: (message: Message) => void) {
      if (!config.userId) return () => send;
      const bound = new WeakMap<SyncSpace, typeof send>();
      const unavailable = () => {};
      return (space: SyncSpace | undefined) => {
        if (!space) return unavailable;
        const existing = bound.get(space);
        if (existing) return existing;
        const live = (message: Message) => {
          if (currentSpace() === space) send(message);
        };
        bound.set(space, live);
        return live;
      };
    },
    invalidateKeys() {
      keyRevision++;
    },
    get space() {
      return currentSpace();
    },
    owns: (id: string) => ids.includes(id),
    changed(id: string) {
      changed.add(id);
    },
    invalidateIndexes() {
      allIndexes = true;
    },
    async prepare(signal: AbortSignal) {
      requestSignal = signal;
      const renewed = keysFor !== signal;
      const revision = keyRevision;
      if (!renewed && preparedRevision === revision)
        return { personal: spaces!.personal, renewed: false, recreated: false };
      const keys = await fetchNativeSyncSpaces({ ...config, credential: config.renewalGrant, signal });
      signal.throwIfAborted();
      if (config.userId) {
        teamAttempts.set(keys.project, signal);
        teamAttempts.set(keys.personal, signal);
      }
      keysFor = signal;
      const recreated =
        (Boolean(config.userId) && renewed) ||
        spaces?.personal.generation !== keys.personal.generation ||
        spaces?.project.generation !== keys.project.generation;
      if (recreated) {
        close();
        allIndexes = true;
        downloaded = false;
        knownIndexes.clear();
        const recordsId = await keys.personal.documentId(JSON.stringify(["pstdio.personal-history", "records-v3"]));
        const sharedId = await keys.project.documentId(historyReferenceName);
        ids = [recordsId, sharedId];
        records = syncFor(context.history.owner, context.history.records, keys.personal, recordsId);
        shared = syncFor(context.references.owner, context.references.store, keys.project, sharedId);
      }
      spaces = keys;
      preparedRevision = revision;
      return { personal: keys.personal, renewed, recreated };
    },
    async status(pendingHeads = false) {
      const record = await records?.status();
      const index = record && {
        ...record,
        pending: record.pending || pendingHeads || (await context.history.indexPending()),
      };
      return documentProgress(
        [index && { ...index, downloaded: index.downloaded && downloaded }, await shared?.status()],
        true,
      );
    },
    async synchronize() {
      await records!.synchronize();
      const pending = new Set(changed);
      changed.clear();
      const full = allIndexes;
      allIndexes = false;
      try {
        const localPending = await context.history.indexPending();
        for (const entry of await context.logs.directory(context.history.owner)) {
          if (entry.name !== "index" || entry.writer !== "device") continue;
          const id = await spaces!.personal.documentId(personalIndexLogName(entry.stream));
          const added = !knownIndexes.has(id);
          knownIndexes.add(id);
          if (!ids.includes(id)) ids.push(id);
          input.subscribe(spaces!.personal.spaceOwner, id);
          if (
            full ||
            added ||
            pending.has(id) ||
            !downloaded ||
            (entry.stream === config.environmentId && localPending)
          )
            await context.history.synchronizeIndex(
              entry.stream,
              entry.stream === config.environmentId,
              spaces!.personal,
              relayFor(spaces!.personal),
            );
        }
        await shared!.synchronize();
        await verifyOwnLogs(spaces!.personal, relayFor(spaces!.personal));
        downloaded = true;
      } catch (error) {
        allIndexes = true;
        throw error;
      }
    },
  };
};
