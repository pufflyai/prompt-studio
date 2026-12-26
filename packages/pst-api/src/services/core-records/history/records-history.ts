import type { HistorySourceOwner } from "pst-db/sqlite";
import type { RouteDeps } from "../../../features/deps";
import { createSqliteAppLifetime } from "../../../sqlite-app-lifetime";
import type { createSqliteAppRecordsState } from "../../../sqlite-app-records-state";
import { createHistoryListeners } from "../../personal-history/listeners";
import { createSessionLogFiles } from "../../personal-history/log-files";
import { readPersonalPrincipal } from "../../personal-history/principal";
import { recordId } from "../../records/identity";
import { recordModelStale } from "../../records/read-model-inputs";
import { createPersonalAnnouncements } from "../../relay/personal-announcements";
import { historyItemId, historyOwnerKey } from "./identity";
import type { HistoryWorkspaceReadOptions } from "./workspace-reads";

interface Input extends HistoryWorkspaceReadOptions {
  manager: ReturnType<typeof createSqliteAppRecordsState>["manager"];
  eventBus: RouteDeps["eventBus"];
  storageRoot: string;
  onError(error: unknown): void;
}
interface Feed {
  projectId: string;
  owner: HistorySourceOwner;
  signal: AbortSignal;
}
type History = RouteDeps["personalHistoryService"];

const startFeed = (input: Input, history: History, feed: Feed) => {
  const { projectId, owner } = feed;
  const user = historyOwnerKey(owner);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, feed.signal]);
  const { identity, eventBus } = input;
  let accepted = identity.revision;
  const current = () => !signal.aborted && accepted === identity.revision;
  const announcements = createPersonalAnnouncements(
    { eventBus, personalHistoryService: history },
    projectId,
    signal,
    current,
  );
  let dirty = false;
  let running: Promise<void> | undefined;
  const refresh = async () => {
    while (dirty && !signal.aborted) {
      dirty = false;
      const login = await identity.read();
      if (signal.aborted || !login || historyOwnerKey(login) !== user) return;
      accepted = identity.revision;
      await announcements.announce();
    }
  };
  const schedule = () => {
    if (signal.aborted) return;
    dirty = true;
    if (running) return;
    running = Promise.resolve()
      .then(refresh)
      .catch((error) => {
        if (!signal.aborted && current() && !dirty) input.onError(error);
      })
      .finally(() => {
        running = undefined;
        if (dirty) schedule();
      });
  };
  const stop = input.manager.records.subscribeSpaceChanges(projectId, (event) => {
    if (event.space.type === "project" && (event.origin === "reset" || event.kinds.includes("core/history-reference")))
      schedule();
    if (event.space.type !== "private" || event.space.userId !== user) return;
    if (event.origin === "reset" || event.kinds.some((kind) => kind.startsWith("core/history-"))) schedule();
  });
  const stopIdentity = identity.watch(schedule);
  schedule();
  return async () => {
    controller.abort();
    stop();
    stopIdentity();
    await running;
  };
};

export const createRecordsHistory = (input: Input) => {
  const {
    manager: { core },
    identity,
    projectWork,
  } = input;
  const options = { identity, projectWork, signal: input.signal, deviceName: input.deviceName };
  const { close: stopSessions, ...sessions } = core.historySessionReads(options);
  const { close: stopWorkspaces, ...workspaces } = core.historyWorkspaceReads(options);
  const { close: stopSnapshots, ...snapshots } = core.historySnapshots(options);
  const { close: stopLists, ...lists } = core.historyLists(options);
  const listeners = createHistoryListeners(identity);
  const lifetime = createSqliteAppLifetime("history", listeners.close);
  const feeds = new Set<() => Promise<void>>();
  const readers = new Set<() => void>();
  let closed = false;
  lifetime.stops.push(stopSessions, stopWorkspaces, stopSnapshots, stopLists, async () => {
    closed = true;
    for (const retire of readers) retire();
    const stopped = await Promise.allSettled([...feeds].map((stop) => stop()));
    const failures = stopped.filter((item) => item.status === "rejected").map((item) => item.reason);
    if (failures.length) throw new AggregateError(failures, "History feed cleanup failed");
  });
  const checkLease = (lease: AbortSignal, error: unknown) => {
    input.signal?.throwIfAborted();
    if (lease.aborted || closed) throw error;
  };
  // Membership notifications revoke a lease even if the manager, account
  // and device are unchanged. Reauthorize before starting a fresh selection.
  const samePrincipal = async (version: string | undefined, lease: AbortSignal) => {
    if (!version) return false;
    const current = await readPersonalPrincipal(identity, input.signal);
    return !!current.login && current.signal === lease && identity.version === version;
  };
  // These lists have no caller-pinned model revision. If a remote turn
  // invalidates preparation or advances history during projection, discard the entire page and reselect
  // once under the same identity. Never retry mutations or pinned reads.
  const latestPage = async <T>(read: () => Promise<T>) => {
    const { revision, version } = identity;
    try {
      return await read();
    } catch (error) {
      const preparing = error instanceof Error && "code" in error && error.code === "model_not_ready";
      if ((!preparing && !recordModelStale(error)) || closed) throw error;
      const lease = identity.signal;
      if (identity.revision !== revision && (!recordModelStale(error) || !(await samePrincipal(version, lease))))
        throw error;
      checkLease(lease, error);
      const page = await read();
      checkLease(lease, error);
      return page;
    }
  };
  const history = {
    ...listeners,
    ...snapshots,
    ...sessions,
    ...workspaces,
    querySessions: (...args: Parameters<typeof lists.querySessions>) => latestPage(() => lists.querySessions(...args)),
    queryWorkspaces: (...args: Parameters<typeof lists.queryWorkspaces>) =>
      latestPage(() => lists.queryWorkspaces(...args)),
    // The account removal path still retires any retained legacy log files.
    logs: createSessionLogFiles(input.storageRoot),
    reference: core.history.reference,
    refreshIdentity: identity.refresh,
    close: lifetime.close,
  } satisfies History;
  return {
    ...history,
    watchCheckpoints(projectId: string, changed: () => void, retire: () => void, id: string, deviceId: string) {
      if (closed) throw new Error("Personal history is closed");
      const version = identity.version;
      const key = recordId("core", historyItemId("session", deviceId, id));
      let active = true;
      const stop = identity.watch(() => {
        if (identity.version !== version) retire();
      });
      const end = input.manager.records.subscribeSpaceChanges(projectId, (event, ids) => {
        if (event.space.type !== "private" || (event.origin !== "reset" && !ids.includes(key))) return;
        const user = event.space.userId;
        void identity
          .read()
          .then((login) => {
            if (active && login && version === identity.version && historyOwnerKey(login) === user) changed();
          })
          .catch((error) => {
            if (active) input.onError(error);
          });
      });
      const dispose = () => {
        active = false;
        stop();
        end();
        readers.delete(shutdown);
      };
      const shutdown = () => {
        dispose();
        retire();
      };
      readers.add(shutdown);
      return dispose;
    },
    attachRecords(feed: Feed) {
      if (closed) throw new Error("Personal history is closed");
      feed.signal.throwIfAborted();
      const release = startFeed(input, history, feed);
      let stopping: Promise<void> | undefined;
      const close = () => (stopping ??= release().finally(() => feeds.delete(close)));
      feeds.add(close);
      return { close };
    },
  };
};
