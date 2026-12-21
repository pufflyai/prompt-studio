import type { SessionMessage } from "pst-api-contracts";
import { sessionLogVersion } from "../../../services/personal-history/log-publication";
import type { SessionsRouteDeps } from "../deps";
import type { SessionEventSink } from "../session-stream-connections";
import { createSessionStatusWriter, terminalSessionStatus } from "./session-stream-status";

type PersonalHistory = SessionsRouteDeps["personalHistoryService"];

const completeRemoteSnapshot = async (
  history: PersonalHistory,
  id: string,
  projectId: string,
  sink: SessionEventSink,
  session: { status: string; updated_at?: string | null } | null,
  completedVersion: string | undefined,
  flush: () => Promise<void>,
  replace: (messages: SessionMessage[]) => void,
) => {
  if (!session || !terminalSessionStatus(session.status)) return;
  const version = sessionLogVersion(session);
  if (version === completedVersion) return version;
  if (!(await history.messagesReady(id, projectId, version))) return;
  await flush();
  // A page commits before its watcher runs; the final snapshot must use that committed page.
  const final = await history.messages(id, projectId);
  if (!final || sink.aborted) return;
  replace(final);
  await sink.write("patch", { op: "replace", path: "/messages", value: final });
  if (await history.messagesReady(id, projectId, version)) return version;
};

/**
 * Reading a synced conversation never attaches a local harness to the source device's session. The reader gets
 * the saved conversation, arriving updates, and a final durable snapshot after completion catches up.
 */
export const streamPersonalSession = async (
  id: string,
  deps: Pick<SessionsRouteDeps, "eventBus" | "personalHistoryService"> & {
    sessionService: { get(id: string): Promise<unknown> };
  },
  output: SessionEventSink,
  follow?: { projectId: string },
) => {
  if (await deps.sessionService.get(id)) return false;
  let session = await deps.personalHistoryService.getSession(id, follow?.projectId);
  if (!session?.project_id) return false;
  const projectId = session.project_id;
  type Update = { index: number; message: SessionMessage; live: boolean };
  const arrived = new Map<number, Update>();
  let wake: (() => void) | undefined;
  const stop = deps.personalHistoryService.watchMessages(
    id,
    (update) => {
      arrived.set(update.index, update);
      wake?.();
    },
    projectId,
  );
  // The session row changes whenever its device changes the queue, so a row event marks the queue
  // for another read. The flag also covers events that arrive while the reader is busy.
  let queueChanged = true;
  let rowChanged = false;
  const refreshQueue = () => {
    queueChanged = true;
    wake?.();
  };
  let checkpointChanged = false;
  let retired = false;
  const stopCheckpoints = deps.personalHistoryService.watchCheckpoints?.(
    projectId,
    () => {
      checkpointChanged = true;
      refreshQueue();
    },
    () => {
      retired = true;
      wake?.();
    },
    id,
    session.device?.id,
  );
  // A queued write or terminal read may finish after the account that opened this stream has gone.
  const sink: SessionEventSink = {
    get aborted() {
      return retired || output.aborted;
    },
    onAbort: (listener) => output.onAbort(listener),
    offAbort: (listener) => output.offAbort?.(listener),
    sleep: (ms) => output.sleep(ms),
    write: async (event, data) => {
      if (!retired) await output.write(event, data);
    },
  };
  const stopIndex = follow && deps.personalHistoryService.watchVisibleIndex(projectId, refreshQueue);
  const unsubscribe = deps.eventBus.subscribe((event) => {
    if (event.table !== "sessions" || (event.data as { id?: string }).id !== id) return;
    rowChanged = true;
    refreshQueue();
  });
  const abort = () => wake?.();
  sink.onAbort(abort);
  const writeStatus = createSessionStatusWriter(sink);
  let completedVersion: string | undefined;
  let sentQueue: string | undefined;
  let sentApprovals: string | undefined;
  let queuePublication: Promise<void> | undefined;
  let queueClosed = false;
  const sendApprovals = async () => {
    const current = await deps.personalHistoryService.getSession(id, projectId);
    if (!current || sink.aborted) return;
    const requests = current.approval_requests ?? [];
    const next = JSON.stringify(requests);
    if (next === sentApprovals || sink.aborted) return;
    sentApprovals = next;
    await sink.write("patch", { op: "replace", path: "/approval_requests", value: requests });
  };
  const sendQueue = async () => {
    if (!queueChanged) return;
    queueChanged = false;
    const shared = await deps.personalHistoryService.queuedMessages(id, projectId);
    if (!shared || queueClosed || sink.aborted) return;
    const value = JSON.stringify(shared);
    if (value === sentQueue) return;
    sentQueue = value;
    await sink.write("queued_messages", shared);
  };
  const publishQueue = () => {
    if (!follow) return sendQueue();
    if (!queueChanged || queuePublication) return;
    queuePublication = sendQueue()
      .catch(async () => {
        sentQueue = undefined;
        if (!queueClosed && !sink.aborted)
          await sink.write("queued_messages", { error: "Could not refresh queued messages" });
      })
      .finally(() => {
        queuePublication = undefined;
        if (queueChanged) wake?.();
      });
    void queuePublication.catch(abort);
  };
  const settle = async (completed: boolean) => {
    // A replacement checkpoint can share the previous row's timestamp.
    // Let the loop read it before ending the stream or reporting completion.
    if (checkpointChanged) return false;
    if (!follow) return completed;
    if (session && (completed || !terminalSessionStatus(session.status))) await writeStatus(session);
    return false;
  };
  const waitForChange = async (idle: boolean) => {
    if (checkpointChanged || arrived.size || rowChanged || (queueChanged && !queuePublication) || sink.aborted) return;
    const change = new Promise<boolean>((resolve) => (wake = () => resolve(false)));
    // Queue records can arrive separately from their session row.
    const timedOut = idle ? await change : await Promise.race([sink.sleep(2000).then(() => true), change]);
    if (timedOut) queueChanged = true;
    wake = undefined;
  };
  try {
    let messages = (await deps.personalHistoryService.messages(id, projectId)) ?? [];
    if (sink.aborted) return true;
    await sink.write("patch", { op: "replace", path: "/messages", value: messages });
    await publishQueue();
    await sendApprovals();
    let pendingLive: Update | undefined;
    const apply = async ({ index, message, live }: Update) => {
      if (sink.aborted || !(await deps.personalHistoryService.getSession(id, projectId))) return;
      // A streaming preview can be ahead of the last saved message; the saved messages arrive in order.
      if (live && index > messages.length) {
        pendingLive = { index, message, live };
        return;
      }
      if (!live && pendingLive?.index === index) pendingLive = undefined;
      if (index > messages.length) {
        // A message arrived before an earlier one this reader has; show the saved conversation again.
        messages = (await deps.personalHistoryService.messages(id, projectId)) ?? [];
        await sink.write("patch", { op: "replace", path: "/messages", value: messages });
        return;
      }
      const op = index < messages.length ? "replace" : "add";
      messages[index] = message;
      await sink.write("patch", { op, path: `/messages/${index}`, value: message });
    };
    const flush = async () => {
      while (arrived.size) {
        for (const index of arrived.keys()) {
          const update = arrived.get(index)!;
          arrived.delete(index);
          await apply(update);
        }
        if (pendingLive?.index === messages.length) {
          if (!arrived.has(pendingLive.index)) arrived.set(pendingLive.index, pendingLive);
          pendingLive = undefined;
        }
      }
    };
    const refreshCheckpoint = async (status: string) => {
      if (!checkpointChanged) return;
      checkpointChanged = false;
      if (terminalSessionStatus(status)) {
        completedVersion = undefined;
        return;
      }
      const next = await deps.personalHistoryService.messages(id, projectId);
      if (!next || sink.aborted || Bun.deepEquals(messages, next)) return;
      messages = next;
      await sink.write("patch", { op: "replace", path: "/messages", value: messages });
    };
    while (!sink.aborted) {
      rowChanged = false;
      session = await deps.personalHistoryService.getSession(id, projectId);
      if (!session || sink.aborted) break;
      await refreshCheckpoint(session.status);
      await flush();
      await publishQueue();
      await sendApprovals();
      if (sink.aborted) break;
      completedVersion = await completeRemoteSnapshot(
        deps.personalHistoryService,
        id,
        projectId,
        sink,
        session,
        completedVersion,
        flush,
        (final) => {
          messages = final;
        },
      );
      const completed = completedVersion !== undefined;
      if (await settle(completed)) break;
      await waitForChange(Boolean(follow && completed));
    }
  } finally {
    queueClosed = true;
    sink.offAbort?.(abort);
    stopIndex?.();
    stopCheckpoints?.();
    stop();
    unsubscribe();
  }
  if (!output.aborted) await output.write("end", { status: retired ? "unknown" : (session?.status ?? "unknown") });
  return true;
};
