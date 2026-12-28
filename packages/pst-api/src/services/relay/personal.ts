import { createDocumentRelayConnection, createLiveConnection } from "pst-sync/relay";
import { personalHistoryProgress } from "../personal-history/log-progress";
import { createPersonalAnnouncements } from "./personal-announcements";
import { personalLiveReceiver } from "./personal-context";
import { createPersonalIndex } from "./personal-index";
import { createPersonalLive } from "./personal-live";
import { createPersonalPreviews } from "./personal-previews";
import { createPersonalSource, type RelayPersonalInput } from "./personal-source";
import { watchPersonalHistory } from "./personal-watches";
import { createRelayFailureLog } from "./relay-failure-log";
import { createSourceActivity } from "./source-activity";

const personalFailureLogs = new Map<string, ReturnType<typeof createRelayFailureLog>>();
const personalSyncFailed = (workbenchId: string, error?: unknown) => {
  const log = personalFailureLogs.get(workbenchId) ?? createRelayFailureLog();
  personalFailureLogs.set(workbenchId, log);
  log({ err: error, event: "relay.personal.reconnecting", workbenchId }, "Personal history sync will retry");
};
// Coalesce local publication without delaying subscription or remote-only catch-up.
const waitForPersonalRun = async (lastRun: number, readAll: boolean, publishing: boolean) => {
  if (!publishing) return lastRun;
  const wait = lastRun + 1000 - Date.now();
  if (wait > 0 && !readAll) await Bun.sleep(wait);
  return Date.now();
};

const closePersonalResources = (resources: { close(): unknown }[]) => {
  for (const resource of resources) resource.close();
};

const closePersonalTransport = (
  channel: { close(): unknown },
  live: { close(): unknown },
  shared: boolean,
  announcements: { clear(): void },
) => {
  channel.close();
  if (!shared) live.close();
  announcements.clear();
};

/**
 * Publishes this device's session history to the user's private space and copies the user's other devices'
 * history here. Each device publishes index changes as an append-only log. Each conversation is a log of
 * completed messages, and streaming text goes over the live channel, which stores nothing.
 */

const personalConnection = (input: RelayPersonalInput, signal: AbortSignal) =>
  input.live ??
  createLiveConnection({
    origin: input.config.relayOrigin,
    projectId: input.config.workbenchId,
    access: input.access,
    signal,
  });

type PersonalLiveMessage = Parameters<ReturnType<typeof createPersonalLive>["send"]>[0];

const progressChanged = (progress: { invalidate(): void }, notify?: () => void) => {
  progress.invalidate();
  notify?.();
};

export const startRelayPersonalHistory = (input: RelayPersonalInput) => {
  const { config, deps } = input;
  const activity = createSourceActivity(input.statusChanged);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, input.signal]);
  const live = personalConnection(input, signal);
  const { context, documents, publishingSessions, publisher, progress, readers } = createPersonalSource({
    ...input,
    signal,
    activity,
    subscribe: (spaceOwner, id) => connection.subscribe(spaceOwner, id),
    interested: (id) => channel.watching(id),
    failed: (id) => {
      // Work from an old socket can reject after the new connection has already drained.
      changedSessions.add(id);
      connection.wake();
    },
    wake: () => connection.wake(),
    admit: (work) => connection.admit(work),
  });
  const { history } = context;
  const liveIn = documents.bindLiveSend<PersonalLiveMessage>((message) => channel.send(message));
  let firstDownloaded = false;
  const { liveReceiver, readLogs, catchUp, requestLog } = readers;

  // Sync state lasts as long as the key generation. An access renewal keeps it; only a lost connection makes the
  // next run check everything again.
  // Publishing everything is needed once per process: changes made before it started were never tracked.
  // Reading everything is needed after a lost connection: the relay's change notices were missed.
  let publishAll = true;
  let readAll = true;
  // The index changed here (session or workspace rows), or the relay reported another device's change.
  let localIndexChanged = true;
  let remoteIndexChanged = true;
  let lastRun = 0;
  const index = createPersonalIndex({ deps, config, context });
  const changedSessions = new Set<string>();
  const localPending = () => localIndexChanged || changedSessions.size > 0;

  const previews = createPersonalPreviews({
    owned: () => index.owned,
    space: () => documents.space,
    sessions: deps.sessionService.store,
    publish: (id, space) => publisher.live(id, space, liveIn(space)),
    wake: () => connection.wake(),
  });
  const announcements = createPersonalAnnouncements(deps, config.workbenchId, signal);
  const prepare = async (attemptSignal: AbortSignal) => {
    const prepared = await activity.run("loading-keys", () => documents.prepare(attemptSignal), attemptSignal);
    await channel.prepare(prepared.personal, index.streaming);
    attemptSignal.throwIfAborted();
    publisher.prepare(prepared.personal, liveIn(prepared.personal));
    if (prepared.renewed || prepared.recreated) {
      readers.reset();
      readAll = true;
      remoteIndexChanged = true;
      progress.invalidate();
    }
    publishAll ||= prepared.recreated;
    return prepared;
  };
  const interrupted = (publishing: { all: boolean; read: boolean }, own: string[]) => {
    publishAll ||= publishing.all;
    readAll ||= publishing.read;
    for (const id of own) changedSessions.add(id);
    localIndexChanged = true;
    index.invalidate();
    remoteIndexChanged = true;
  };
  const connection = createDocumentRelayConnection({
    live,
    origin: config.relayOrigin,
    projectId: config.workbenchId,
    access: input.access,
    signal,
    acceptsChange: (change) => documents.owns(change.documentId),
    onReady: documents.invalidateKeys,
    onDisconnect: (reason) => {
      if (reason === "offline") documents.invalidateIndexes();
    },
    onStatusChange: () => {
      if (!connection.status().connected) {
        readAll = true;
        readers.reset();
      }
      input.statusChanged?.();
    },
    synchronize: async (attemptSignal) => {
      activity.start();
      const { personal } = await prepare(attemptSignal);
      const full = publishAll || readAll;
      const captured = full || localIndexChanged;
      localIndexChanged = false;
      const publishing = { all: publishAll, read: readAll };
      publishAll = false;
      readAll = false;
      const own = [...changedSessions];
      changedSessions.clear();
      try {
        const local = captured || own.length > 0 || publisher.hasPendingHeads();
        lastRun = await waitForPersonalRun(lastRun, publishing.read, local);
        if (captured) {
          const previous = await activity.run("personal-index", () => index.capture(full), attemptSignal);
          await channel.prepare(personal, index.streaming);
          previews.admitted(previous);
        }
        attemptSignal.throwIfAborted();
        const sessions = publishing.all ? [...index.owned] : own.filter((id) => index.owned.has(id));
        for (const id of sessions) publishingSessions.add(id);
        await activity.run(
          "publishing-history",
          () => publisher.publish(sessions, personal, documents.relayFor(personal), { skipUnchanged: publishing.all }),
          attemptSignal,
        );
        attemptSignal.throwIfAborted();
        previews.flush();
        const remote = remoteIndexChanged;
        remoteIndexChanged = false;
        const indexSynced = await activity.run(
          "personal-index",
          () => publisher.synchronizeIndex(full, captured, remote),
          attemptSignal,
        );
        attemptSignal.throwIfAborted();
        if (indexSynced) await channel.prepare(personal, index.streaming);
        // Reading stops for local changes, which wake the next pass: it publishes them, then reads on.
        if (publishing.read || indexSynced || captured || readers.unread())
          await activity.run(
            "receiving-history",
            () => readLogs(personal, documents.relayFor(personal), index.owned, localPending),
            attemptSignal,
          );
        if (indexSynced) await announcements.announce();
        firstDownloaded ||= progress.status(new Set()).downloaded && (await documents.status()).downloaded;
        activity.complete();
      } catch (error) {
        interrupted(publishing, own);
        throw error;
      } finally {
        publishingSessions.clear();
        input.statusChanged?.();
      }
    },
    onError: (error) => personalSyncFailed(config.workbenchId, error),
  });
  const channel = createPersonalLive({
    live,
    ready: previews.ready,
    history: {
      readingSessions: () => deps.personalHistoryService.readingSessions(config.workbenchId),
      watchReaders: deps.personalHistoryService.watchReaders,
    },
    logSource: history.logSource,
    watchingChanged: (id, active) => publisher.watch(id, active, liveIn(documents.space)),
    logChanged: (id, format) => {
      requestLog(id, format);
      if (!documents.space) return;
      const space = documents.space;
      void connection
        .admit(() => activity.run("receiving-history", () => catchUp(id, space, documents.relayFor(space), format)))
        .catch(() => {
          // Admission already schedules recovery. Restarting here lets a reader
          // subscription interrupt backoff and count the same missing log twice.
          readAll = true;
          connection.wake();
        });
    },
    received: personalLiveReceiver(liveReceiver, () => documents.space),
    owns: documents.owns,
    changed: (id) => {
      documents.changed(id);
      remoteIndexChanged = true;
      progressChanged(progress, input.statusChanged);
      connection.wake();
    },
  });
  const stopWatching = watchPersonalHistory({
    deps,
    owner: history.owner,
    announcing: () => announcements.state.announcing,
    ownsSession: (id) => index.owned.has(id),
    preview: previews.changed,
    indexChanged: (id) => {
      if (id) {
        changedSessions.add(id);
        index.changed(id);
      } else index.changed();
      localIndexChanged = true;
      progressChanged(progress, input.statusChanged);
      connection.wake();
    },
    conversationChanged: (id) => {
      changedSessions.add(id);
      input.statusChanged?.();
      connection.wake();
    },
    statusChanged: input.statusChanged,
  });
  return {
    retry: connection.retry,
    prepareRetry: connection.prepareRetry,
    restart: connection.restart,
    async status() {
      const indexStatus = await documents.status(publisher.hasPendingHeads());
      const pending = new Set([...changedSessions, ...publishingSessions].filter((id) => index.owned.has(id)));
      const logs = progress.status(pending);
      return {
        ...personalHistoryProgress(indexStatus, logs, firstDownloaded, connection.status()),
        ...activity.status(),
      };
    },
    done: connection.done.finally(async () => {
      await stopWatching();
      closePersonalResources([channel, documents, publisher, liveReceiver, activity]);
    }),
    close() {
      void stopWatching();
      controller.abort();
      closePersonalTransport(channel, live, Boolean(input.live), announcements);
    },
  };
};
