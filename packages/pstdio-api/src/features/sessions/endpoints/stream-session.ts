import type { JsonPatch, SessionMessage } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "../deps";
import { getSessionHistory, SessionNotFoundError } from "../session-history";
import { type ActiveSession, IDLE_TURN_PATH } from "../session-store";
import type { SessionEventSink } from "../session-stream-connections";
import { followSessionRuns, type SessionEntryRead } from "./follow-session-runs";
import { streamPersonalSession } from "./stream-personal-session";
import { createStreamQueuePublisher, type StreamQueuePublisher } from "./stream-session-queue";

const snapshot = (messages: SessionMessage[], sink: SessionEventSink) =>
  sink.write("patch", { op: "replace", path: "/messages", value: messages });
const isTerminal = (status?: string | null) =>
  ["completed", "failed", "cancelled", "disconnected"].includes(status ?? "");

// Waits wake every second so an unsubscribed or replaced run stops promptly.
const withinTick = async <T>(pending: Promise<T>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 1000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const streamLivePatches = async (
  patches: AsyncIterable<JsonPatch>,
  sink: SessionEventSink,
  queue?: StreamQueuePublisher,
) => {
  let aborted = false;
  const iterator = patches[Symbol.asyncIterator]();
  const abort = () => {
    aborted = true;
    void iterator.return?.();
  };
  sink.onAbort(abort);
  let next: Promise<IteratorResult<JsonPatch>> | undefined;
  try {
    while (!aborted) {
      next ??= iterator.next();
      const item = await withinTick(next);
      if (aborted) break;
      if (!item) continue;
      next = undefined;
      if (item.done) break;
      const patch = item.value;
      if (queue) await queue.beforePatch(patch);
      const approval = patch.path === "/approval_request";
      await sink.write(approval ? "approval_request" : "patch", approval ? patch.value : patch);
    }
    return aborted;
  } finally {
    sink.offAbort?.(abort);
    await iterator.return?.();
  }
};

const waitForEntry = async (id: string, deps: SessionsRouteDeps, sink: SessionEventSink, previous?: ActiveSession) => {
  // The run status is published before its owner. Native history from an earlier
  // run does not mean the new run is ready, and must not end this subscription.
  while (!sink.aborted) {
    const entry = deps.sessionService.store.get(id);
    if (entry && entry !== previous) return entry;
    const current = await deps.sessionService.get(id);
    if (!current || current.status === "cancelled") return null;
    if (isTerminal(current.status)) {
      if (!previous || !(await deps.sessionQueueEntriesService.listPendingBySession(id)).length) return null;
    }
    await sink.sleep(previous ? 200 : 500);
  }
  return null;
};

const streamEntry = async (
  id: string,
  entry: ActiveSession,
  deps: SessionsRouteDeps,
  sink: SessionEventSink,
  subscription: { follow: true } | { follow: false; queue: StreamQueuePublisher },
): Promise<SessionEntryRead> => {
  const queue = subscription.follow ? undefined : subscription.queue;
  while (!sink.aborted) {
    const conversation = await withinTick(entry.conversationReady).catch((error) => {
      if (deps.sessionService.store.get(id) !== entry) return null;
      throw error;
    });
    if (deps.sessionService.store.get(id) !== entry) return "replaced";
    if (!conversation) continue;
    // A one-shot reader expects a fresh snapshot after backpressure. Only a live watch replays short bursts.
    const current = conversation.snapshotAndSubscribe({ preferPatches: subscription.follow });
    const iterator = current.stream[Symbol.asyncIterator]();
    try {
      if (queue) await queue.snapshot(current.messages);
      // Conversation watches retain the previous turn across reconnects. Send the
      // subscribed owner's state, including a missed resume, before replaying history.
      if (!queue || entry.idleTurn)
        await sink.write("patch", { op: "replace", path: IDLE_TURN_PATH, value: entry.idleTurn });
      await snapshot(current.messages, sink);
      await sink.write("patch", {
        op: "replace",
        path: "/approval_requests",
        value: entry.approvalService.pendingRequests(),
      });
      const aborted = await streamLivePatches({ [Symbol.asyncIterator]: () => iterator }, sink, queue);
      return aborted ? "aborted" : "drained";
    } finally {
      await iterator.return?.();
    }
  }
  return "aborted";
};

const readHistory = (id: string, deps: SessionsRouteDeps) =>
  getSessionHistory(id, deps).catch((error) => {
    if (error instanceof SessionNotFoundError) return null;
    throw error;
  });

const sendInactiveSnapshot = async (
  id: string,
  deps: SessionsRouteDeps,
  sink: SessionEventSink,
  queue?: StreamQueuePublisher,
) => {
  const history = await readHistory(id, deps);
  if (!history) return null;
  const entry = deps.sessionService.store.get(id);
  if (entry) return entry;
  if (queue) await queue.snapshot(history);
  const next = deps.sessionService.store.get(id);
  if (next) return next;
  await snapshot(history, sink);
  return null;
};

// Returns true when the subscription stopped before the session ended.
const streamRuns = async (id: string, deps: SessionsRouteDeps, sink: SessionEventSink, queue: StreamQueuePublisher) => {
  let entry = deps.sessionService.store.get(id) ?? (await waitForEntry(id, deps, sink));
  if (sink.aborted) return true;
  if (!entry) entry = await sendInactiveSnapshot(id, deps, sink, queue);
  while (entry) {
    if ((await streamEntry(id, entry, deps, sink, { follow: false, queue })) === "aborted") return true;
    entry = await waitForEntry(id, deps, sink, entry);
    if (sink.aborted) return true;
  }
  return false;
};

export const streamSession = async (
  id: string,
  deps: SessionsRouteDeps,
  sink: SessionEventSink,
  follow?: { projectId: string; remote: boolean; harnessId: string | null },
) => {
  await sink.write("ready", {
    sessionId: id,
    ...(follow && { observation: { remote: follow.remote, harnessId: follow.harnessId } }),
  });
  if (await streamPersonalSession(id, deps, sink, follow)) return;
  if (follow && (await deps.sessionService.get(id))?.project_id !== follow.projectId) return;
  // One publisher per subscription keeps the queue live between runs too.
  const queue = createStreamQueuePublisher(id, deps, sink);
  try {
    if (follow) {
      // Queue enrichment owns its own publisher. Slow attachment reads cannot delay the transcript.
      void queue.publish();
      await followSessionRuns(
        id,
        follow.projectId,
        deps,
        sink,
        () => readHistory(id, deps),
        (entry) => streamEntry(id, entry, deps, sink, { follow: true }),
        () => void queue.publish(),
      );
      return;
    }
    if (await streamRuns(id, deps, sink, queue)) return;
  } finally {
    const pending = queue.close();
    if (!follow) await pending;
  }
  const session = await deps.sessionService.get(id);
  await sink.write("end", { status: session?.status ?? "unknown" });
};
