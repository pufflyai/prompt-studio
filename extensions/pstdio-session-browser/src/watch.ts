import type { ApprovalRequest, ChatDraft, SessionMessage } from "@pstdio/sdk/extensions";
import {
  applySessionMessagePatch,
  type ChatRendererEvent,
  type ChatRendererSnapshot,
  type ChatRendererStreamEvent,
  type CommandContext,
  defineCommand,
  type ExtensionSessionStreamEvent,
  type JsonObject,
  params,
  type ResourceRef,
  streamOf,
} from "@pstdio/sdk/extensions";
import { createStreamObservation } from "./changes";
import { diagnosticChatFrames } from "./chat-stream-diagnostics";
import { conversationOperations } from "./controls";
import { conversationState } from "./conversation-state";
import { confirmNativeInputs } from "./native-submission";
import type { readQueue } from "./queue-snapshot";
import { createRecoveryBackoff } from "./recovery-backoff";
import { sessionId } from "./resource";
import { selectedHarness } from "./selection";
import { createSessionMetadataQuery, retainCurrentMetadata, type SessionMetadata } from "./session-metadata-query";
import { executionNotice, type readSessionSnapshot } from "./snapshot";
import { createTranscriptWatch } from "./watch-transcript";

type ChatWatchUpdate =
  | { snapshot: ChatRendererSnapshot }
  | { recoverDraft: ChatDraft }
  | { patch: Extract<ChatRendererEvent, { patch: unknown }>["patch"] };

export const approvalSnapshot = (approval?: ApprovalRequest): ChatRendererSnapshot["approval"] => {
  if (!approval) return null;
  // Name what the tool will do, so the person can judge the request before allowing it.
  // The tool call in the transcript keeps the full command; a long one would push the form off screen.
  const input = (approval.toolInput as { command?: unknown } | null)?.command;
  const command = typeof input === "string" ? input.trim() : "";
  const shown = command.length > 200 ? `${command.slice(0, 200)}…` : command;
  return {
    id: approval.id,
    title: shown ? `Allow ${approval.toolName} to run: ${shown}` : `Allow ${approval.toolName}?`,
    choices: [
      { id: "approve", label: "Allow" },
      { id: "deny", label: "Deny" },
    ],
  };
};

const startedAt = (value?: string | null) => (value ? new Date(value).getTime() : undefined);
const retainDraftWatch = (signal: AbortSignal) =>
  new Promise<void>((done) => {
    if (signal.aborted) done();
    else signal.addEventListener("abort", () => done(), { once: true });
  });

const readWhileWatching = async (read: Promise<unknown>, signal: AbortSignal) => {
  const cancelled = Promise.withResolvers<false>();
  const abort = () => cancelled.resolve(false);
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([read.then(() => true), cancelled.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
};

const matchesCanonicalMessages = (messages: SessionMessage[], displayed: SessionMessage[]) =>
  displayed.length === messages.length && displayed.every((message, index) => message === messages[index]);

const watchNotice = (current: Awaited<ReturnType<typeof readSessionSnapshot>> | undefined, queueError?: string) =>
  current ? executionNotice(current.reads.execution, queueError) || current.nativeNotice : queueError;

const runStatusSnapshot = (value: unknown) => {
  const { status, startedAt: started } = value as { status: string; startedAt: string | null };
  const streaming = ["in_progress", "awaiting_input"].includes(status);
  return {
    streaming,
    streamingStartedAt: startedAt(started),
    ...(!streaming && { approval: null }),
  };
};

const displayConversation = (
  id: string,
  messages: SessionMessage[],
  queued: Awaited<ReturnType<typeof readQueue>> | undefined,
  harnessId: string | undefined,
  remote: boolean,
  hasTranscript: boolean,
  hasQueueSnapshot: boolean,
) => {
  const state = conversationState(id, [...messages, ...(queued?.messages ?? [])], queued?.queue, harnessId, remote);
  return {
    ...state,
    ...(queued?.error && { queueReadOnly: true, operations: conversationOperations(remote, true) }),
    messages: hasTranscript ? state.messages : undefined,
    queuedFollowUps: hasQueueSnapshot ? state.queuedFollowUps : undefined,
  };
};

const displayQueue = (
  displayed: ReturnType<typeof displayConversation>,
  messages: SessionMessage[],
  canonicalDisplay: boolean,
) => {
  if (canonicalDisplay && displayed.messages && matchesCanonicalMessages(messages, displayed.messages))
    delete displayed.messages;
  return displayed;
};

const matchesDisplayedQueue = (ids: string[], displayed: ReturnType<typeof displayConversation>) =>
  !displayed.queuedFollowUps ||
  (ids.length === displayed.queuedFollowUps.length &&
    displayed.queuedFollowUps.every(({ id }, index) => id === ids[index]));

const writeFrames = async (ctx: CommandContext, id: string, revision: number, event: ChatWatchUpdate) => {
  for (const frame of diagnosticChatFrames(id, { revision, ...event })) {
    if (ctx.signal.aborted) return;
    await ctx.stream.write(JSON.parse(JSON.stringify(frame)));
  }
};

const returnInput =
  (signal: AbortSignal, write: (event: ChatWatchUpdate) => Promise<void>) => async (recoverDraft: ChatDraft) => {
    await write({ recoverDraft });
    return !signal.aborted;
  };

const watchSavedConversation = async (ctx: CommandContext, id: string, draftClientId?: string) => {
  let revision = 0;
  let messages: SessionMessage[] = [];
  let queued: Awaited<ReturnType<typeof readQueue>> | undefined;
  let approvals: ApprovalRequest[] = [];
  let harnessId: string | undefined;
  let remote = false;
  let available = true;
  let hasTranscript = false;
  let hasQueueSnapshot = false;
  let canonicalDisplay = false;
  let displayedQueueIds: string[] = [];
  let followsConversation = false;
  let queueClock = 0;
  let runClock = 0;
  let writes = Promise.resolve();
  let wake = Promise.withResolvers<void>();
  const changed = () => wake.resolve();
  const metadataPresented = Promise.withResolvers<void>();
  const stopping = new AbortController();
  const abort = () => {
    stopping.abort();
    changed();
  };
  ctx.signal.addEventListener("abort", abort, { once: true });
  let failure: unknown;
  let stopMetadata = () => {};
  const queueRecovery = createRecoveryBackoff(() => metadata.refresh("queue"));
  const recoverQueue = (readOnly: boolean) => {
    if (remote && available && readOnly) queueRecovery.failed();
    else queueRecovery.succeeded();
  };
  const enqueue = (send: () => Promise<unknown>) => {
    writes = writes.then(send).then(() => {});
    // Own a rejected write while other public stream callbacks are pending.
    void writes.catch((error) => {
      failure = error;
      abort();
    });
    return writes;
  };
  const writeEvent = (event: ChatWatchUpdate) => enqueue(() => writeFrames(ctx, id, revision++, event));
  const observe = createStreamObservation(ctx, id, (observation) =>
    writeFrames(ctx, id, revision++, { snapshot: observation }),
  );
  const observation = () =>
    observe(metadata.query.getSnapshot().data?.session, hasTranscript ? messages : undefined, approvals[0]?.id);
  const write = (snapshot: ChatRendererSnapshot) => {
    if (snapshot.messages) canonicalDisplay = matchesCanonicalMessages(messages, snapshot.messages);
    if (snapshot.queuedFollowUps) displayedQueueIds = snapshot.queuedFollowUps.map(({ id }) => id);
    writeEvent({ snapshot });
    const send = observation();
    return send ? enqueue(send) : writes;
  };
  const display = () => displayConversation(id, messages, queued, harnessId, remote, hasTranscript, hasQueueSnapshot);
  const notice = () => watchNotice(metadata.query.getSnapshot().data, queued?.error);
  const updateRunStatus = (value: unknown) => {
    const snapshot = runStatusSnapshot(value);
    if (!snapshot.streaming) approvals = [];
    return write(snapshot);
  };
  const patch = async (data: Extract<ExtensionSessionStreamEvent, { event: "patch" }>["data"]) => {
    if (data.path === "/approval_requests") {
      approvals = Array.isArray(data.value) ? (data.value as ApprovalRequest[]) : [];
      await write({ approval: approvalSnapshot(approvals[0]) });
      return;
    }
    const next = applySessionMessagePatch(messages, data);
    if (next === messages) return;
    messages = next;
    if (data.path === "/messages") hasTranscript = true;
    // The native owner already holds history. Forward indexes only while queue projection leaves
    // the transcript unchanged; reconnect snapshots and projected/reordered queues re-establish it.
    const displayed = display();
    if (
      data.path !== "/messages" &&
      canonicalDisplay &&
      displayed.messages &&
      matchesCanonicalMessages(messages, displayed.messages) &&
      matchesDisplayedQueue(displayedQueueIds, displayed)
    ) {
      const send = observation();
      writeEvent({
        patch: {
          op: data.op,
          path: data.path,
          ...(data.op === "remove" ? {} : { value: messages[Number(data.path.slice("/messages/".length))] }),
        },
      });
      await (send ? enqueue(send) : writes);
    } else await write(displayed);
  };
  const acceptQueued = async (data: Extract<ExtensionSessionStreamEvent, { event: "queued_messages" }>["data"]) => {
    queueClock++;
    if ("error" in data) {
      queued = { messages: queued?.messages ?? [], queue: queued?.queue, error: data.error };
      recoverQueue(true);
      await write({
        notice: data.error,
        queueReadOnly: true,
        operations: conversationOperations(remote, true),
      });
      return;
    }
    queued = { ...data, error: undefined };
    hasQueueSnapshot = true;
    recoverQueue(Boolean(data.queue?.readOnly));
    await write({
      ...displayQueue(display(), messages, canonicalDisplay),
      notice: notice(),
      operations: conversationOperations(remote, Boolean(data.queue?.readOnly)),
    });
  };
  const transcript = createTranscriptWatch(
    ctx,
    id,
    async (event, shouldPublishEnd) => {
      if (event.event === "ready") {
        const { observation } = event.data as { observation?: { remote: boolean; harnessId: string | null } };
        if (observation) {
          followsConversation = true;
          remote = observation.remote;
          harnessId = observation.harnessId ?? undefined;
        }
        return;
      }
      // Older hosts own a run-scoped stream without its own session identity or run state.
      if (!followsConversation) await readWhileWatching(metadataPresented.promise, stopping.signal);
      if (ctx.signal.aborted || failure) return;
      switch (event.event) {
        case "patch":
          return event.data.path === "/session_status" ? updateRunStatus(event.data.value) : patch(event.data);
        case "queued_messages":
          return acceptQueued(event.data);
        case "approval_request":
          approvals = [...approvals.filter((item) => item.id !== event.data.id), event.data];
          return write({ approval: approvalSnapshot(approvals[0]) });
        case "end":
          if (!shouldPublishEnd()) return;
          runClock++;
          return write({ streaming: false, approval: null });
      }
    },
    (error) => write({ notice: error instanceof Error ? error.message : String(error) }),
  );
  const metadata = createSessionMetadataQuery(ctx, id, () => ({ queue: queueClock, run: runClock }));
  const applyMetadata = async (result: SessionMetadata) => {
    const { session, reads, readAt } = result;
    const snapshot = { ...result.snapshot };
    harnessId = selectedHarness(snapshot.values ?? {})?.harnessId;
    remote = Boolean(snapshot.nativeHarnessAccount?.remote);
    available = reads.execution.available;
    if (!available) queueRecovery.succeeded();
    if (!result.queueRead || queueClock !== readAt.queue) {
      delete snapshot.queuedFollowUps;
      delete snapshot.queueReadOnly;
      delete snapshot.queueSteeringUnavailableReason;
      delete snapshot.operations;
    } else {
      recoverQueue(Boolean(reads.queued.error || reads.queued.queue?.readOnly));
      queued = reads.queued.error
        ? { ...reads.queued, messages: queued?.messages ?? [], queue: queued?.queue }
        : reads.queued;
      hasQueueSnapshot ||= !reads.queued.error;
      if (!reads.queued.error) Object.assign(snapshot, displayQueue(display(), messages, canonicalDisplay));
    }
    // Queue fields and their notice share one clock, including cached inputs used by
    // unrelated later metadata hints. A stale RPC cannot retire a streamed recovery.
    metadata.accepted(result, queued ?? reads.queued);
    snapshot.notice = notice();
    retainCurrentMetadata(snapshot, result, followsConversation, runClock);
    await write(snapshot);
    const refresh = result.sessionRead ? undefined : () => metadata.refresh("session");
    if (result.sessionRead || result.marks.some(([field]) => field === "storage"))
      await confirmNativeInputs(ctx, id, session, returnInput(ctx.signal, writeEvent), draftClientId, refresh);
    if (!followsConversation) transcript.updateLegacyRun(startedAt(session.lastRequestStarted));
    metadataPresented.resolve();
  };
  const reportMetadataError = async (error: unknown) => {
    if (!followsConversation) throw error;
    await write({ notice: error instanceof Error ? error.message : String(error) });
  };
  try {
    transcript.connect();
    stopMetadata = metadata.observe(changed);
    let accepted: ReturnType<typeof metadata.query.getSnapshot>["data"];
    while (!ctx.signal.aborted) {
      const waiting = wake.promise;
      const read = await readWhileWatching(metadata.query.read(), stopping.signal);
      if (!read && !followsConversation) ctx.signal.throwIfAborted();
      if (ctx.signal.aborted) break;
      if (failure) throw failure;
      const state = metadata.query.getSnapshot();
      if (state.error) await reportMetadataError(state.error);
      const result = state.data;
      if (result && result !== accepted) {
        accepted = result;
        await applyMetadata(result);
      }
      if (ctx.signal.aborted) break;
      await waiting;
      wake = Promise.withResolvers<void>();
    }
  } finally {
    stopping.abort();
    queueRecovery.close();
    stopMetadata();
    metadata.dispose();
    ctx.signal.removeEventListener("abort", abort);
    await transcript.close();
    await writes;
  }
};

export const watchConversation = async (ctx: CommandContext, resource?: ResourceRef, draftClientId?: string) => {
  const id = sessionId(resource);
  // A visible draft retains its shared watch until disposal, without reconnect churn.
  if (!id) return retainDraftWatch(ctx.signal);
  const hold = await ctx.sessions.retainResources(id);
  try {
    await watchSavedConversation(ctx, id, draftClientId);
  } finally {
    hold.close();
  }
};

export const watch = defineCommand({
  id: "watch",
  title: "Watch conversation",
  stream: streamOf<ChatRendererStreamEvent & JsonObject>(),
  params: {
    renderer: params.json<{ resource?: ResourceRef }>(),
    // Routes failed accepted input only to its invoking native owner; no saved drafts are read.
    draftClientId: params.text(),
    draftKey: params.text(),
  },
  run: (ctx, input) => watchConversation(ctx, input.renderer?.resource ?? ctx.resource, input.draftClientId),
});
