import { extensionTransportName } from "pstdio-api-contracts/extension-host";
import type { StorageOwner } from "pstdio-sync";
import type { SyncSpace } from "pstdio-sync/encryption";
import {
  createLogStreamSync,
  type LogDirectoryEntry,
  type LogRemote,
  type LogStreamStore,
  RetainedLogHistoryError,
} from "pstdio-sync/logs";
import type { DocumentRelay, SubscribeDocument } from "pstdio-sync/relay";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";

type Entry = { documentId: string; remote: LogRemote; tail: Promise<unknown>; error?: unknown };

/** Installs one owner's lazy log transport; unopened histories never enter the ordinary document sweep. */
export const createRelayLogs = (input: {
  owner: StorageOwner;
  space: SyncSpace;
  service: ExtensionsRouteDeps["extensionStorageService"]["logs"];
  relay: (documentId: string) => DocumentRelay;
  signal: AbortSignal;
  readOnly?: boolean;
  subscribe?: SubscribeDocument;
  statusChanged?: () => void;
}) => {
  const entries = new Map<string, Promise<Entry>>();
  const documents = new Set<string>();
  let closed = false;
  const create = async (entry: LogDirectoryEntry, store: LogStreamStore) => {
    const documentId = await input.space.documentId(
      extensionTransportName(input.owner.extensionId, "append-log-v1", entry.name, entry.scope, entry.stream),
    );
    input.signal.throwIfAborted();
    if (closed) throw new Error("Log connection is closed");
    const relay = input.relay(documentId);
    let manifests: ReturnType<typeof input.service.manifests> | undefined;
    const sync = createLogStreamSync({
      space: input.space,
      documentId,
      relay,
      store,
      canCompact: !input.readOnly && (entry.writer !== "device" || entry.stream === (await input.service.writerId())),
      manifestBlobs: async () => {
        if (!relay.manifestBlobs) throw new Error("Relay does not support log manifest references");
        manifests ??= input.service.manifests(input.owner, input.space, await relay.manifestBlobs());
        return manifests;
      },
    });
    const state: Entry = { documentId, remote: sync, tail: Promise.resolve() };
    const run = <T>(action: () => Promise<T>) => {
      const next = state.tail.then(async () => {
        input.signal.throwIfAborted();
        if (closed) throw new Error("Log connection is closed");
        try {
          const value = await action();
          state.error = undefined;
          return value;
        } catch (error) {
          state.error = error;
          throw error;
        } finally {
          input.statusChanged?.();
        }
      });
      state.tail = next.catch(() => {});
      return next;
    };
    const readRetained = async <T>(read: () => Promise<T>, local?: () => Promise<T>) => {
      try {
        return await run(read);
      } catch (error) {
        // Keep the repair visible through status, even when the local read succeeds.
        if (input.readOnly && local && error instanceof RetainedLogHistoryError) return local();
        throw error;
      }
    };
    state.remote = {
      publish: () => (input.readOnly && !relay.bridge?.upgraded() ? Promise.resolve() : run(sync.publish)),
      read: (options) =>
        readRetained(
          () => sync.read(options),
          () => store.read(options),
        ),
      plan: (options) => readRetained(() => sync.plan(options), store.plan?.bind(store, options)),
      compact: () => run(sync.compact),
    };
    documents.add(documentId);
    input.subscribe?.(input.space.spaceOwner, documentId);
    return state;
  };
  const connect = async (entry: LogDirectoryEntry, store: LogStreamStore) => {
    const key = JSON.stringify([entry.name, entry.scope, entry.stream]);
    let current = entries.get(key);
    if (!current) {
      current = create(entry, store);
      entries.set(key, current);
    }
    return (await current).remote;
  };
  const detach = input.service.attach(input.owner, connect);
  return {
    async publish(frozen = false) {
      input.signal.throwIfAborted();
      if (frozen) {
        // During the bridge window even never-opened device logs need a complete local copy.
        for (const entry of await input.service.directory(input.owner)) {
          input.signal.throwIfAborted();
          const log = await connect(entry, await input.service.stream(input.owner, entry));
          await log.publish();
        }
      } else if (!input.readOnly) await input.service.publish(input.owner);
      // Owner directory changes can reveal a new device stream to an active follower.
      input.service.notify(input.owner);
    },
    has: (documentId: string) => documents.has(documentId),
    changed(documentId: string) {
      if (!documents.has(documentId)) return false;
      input.service.notify(input.owner);
      return true;
    },
    async status() {
      const initialized = await Promise.all([...entries.values()]);
      return {
        downloaded: true,
        pending:
          initialized.some((entry) => entry.error instanceof RetainedLogHistoryError) ||
          (await input.service.pending(input.owner)),
        needsAttention: initialized.some((entry) => entry.error !== undefined),
      };
    },
    async close() {
      closed = true;
      detach();
      await Promise.allSettled([...entries.values()].map(async (entry) => (await entry).tail));
      entries.clear();
      documents.clear();
    },
  };
};
