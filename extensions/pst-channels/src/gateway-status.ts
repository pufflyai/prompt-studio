import { slackMessageId } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { retryCleanup } from "./gateway-reactions";
import type { Inbound } from "./inbound-store";
import type { reactionMarkers } from "./reaction-markers";
import { platformError, postFailure } from "./slack-errors";

export const gatewayStatus = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<unknown>,
  signal: AbortSignal,
) => {
  const active = new Map<string, Inbound>();
  const provisional = new Set<string>();
  let restored = false;
  const send = (payload: object, current = () => true) => {
    void retryCleanup(
      async () => {
        if (current()) await write(encodeGatewayFrame({ version: 1, ...address, kind: "threadStatus", ...payload }));
      },
      signal,
      () => console.warn("Could not request Slack thread status."),
    );
  };
  const change = (event: Inbound, working: boolean, verify = false, posted = false) => {
    if (event.teamId !== address.teamId || !event.botUserId) return;
    const confirmed = working && !verify && provisional.has(event.id);
    if (!confirmed && active.has(event.id) === working) {
      // A final answer after a plan, or each additional part, clears Slack again.
      if (
        !posted ||
        ![...active.values()].some((other) => other.channelId === event.channelId && other.threadTs === event.threadTs)
      )
        return;
    }
    if (verify) provisional.add(event.id);
    else provisional.delete(event.id);
    if (working) active.set(event.id, event);
    else active.delete(event.id);
    const { channelId, threadTs, messageTs, botUserId } = event;
    send(
      { channelId, threadTs, messageTs, botUserId, working, verify },
      () => active.has(event.id) === working && (!verify || provisional.has(event.id)),
    );
  };
  return {
    workingIds: active,
    fallback(frame: unknown, add: (event: Inbound) => void) {
      if (!matchesGateway(frame, address) || frame.kind !== "statusFallback") return false;
      for (const event of active.values()) {
        if (
          event.botUserId === frame.botUserId &&
          event.channelId === frame.channelId &&
          event.messageTs === frame.messageTs
        )
          add(event);
      }
      return true;
    },
    startWorking: (event: Inbound) => change(event, true),
    restoreOwner: (event: Inbound) => change(event, true, true),
    stopWorking: (event: Inbound, posted = false) => change(event, false, false, posted),
    restoring: () => !restored,
    statusReady() {
      if (restored) return;
      restored = true;
      send({ ready: true });
    },
  };
};

type Thread = {
  owners: Set<string>;
  verify?: boolean;
  expires?: number;
  retry?: number;
  reconcile?: number;
  fallback: Set<string>;
  pending?: Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
};

export const receiveStatus = (
  address: GatewayAddress,
  botUserId: string,
  markers: ReturnType<typeof reactionMarkers>,
  setStatus: (channel: string, thread: string, working: boolean) => Promise<unknown>,
  write: (frame: Uint8Array) => void,
  signal: AbortSignal,
  {
    refreshMs = 60_000,
    audience,
    retryMs = 1000,
  }: { refreshMs?: number; audience?: (channel: string) => Promise<boolean>; retryMs?: number } = {},
) => {
  const threads = new Map<string, Thread>();
  signal.addEventListener(
    "abort",
    () => {
      for (const thread of threads.values()) clearTimeout(thread.timer);
      threads.clear();
    },
    { once: true },
  );
  const fallback = (thread: Thread, channelId: string) => {
    for (const ts of thread.owners) {
      if (signal.aborted || thread.fallback.has(ts)) continue;
      thread.fallback.add(ts);
      write(
        encodeGatewayFrame({
          version: 1,
          ...address,
          kind: "statusFallback",
          botUserId,
          channelId,
          messageTs: ts,
        }),
      );
    }
  };
  const clear = async (thread: Thread, channel: string, ts: string) => {
    thread.retry = undefined;
    if (!(await markers.owns(channel, ts)) || thread.owners.size || signal.aborted) return;
    thread.expires ??= Date.now() + 120_000;
    try {
      if (Date.now() < thread.expires) await setStatus(channel, ts, false);
    } catch (error) {
      const failure = postFailure(error);
      if (failure.kind === "uncertain") thread.reconcile = retryMs;
      if (failure.kind !== "rejected" && platformError(error) !== "unknown_method" && Date.now() < thread.expires) {
        const delay = failure.kind === "rateLimited" ? Math.max(retryMs, failure.retryAfterMs) : retryMs;
        thread.retry = Math.min(delay, thread.expires - Date.now());
        return;
      }
    }
    await markers.forget(channel, ts);
  };
  const show = async (thread: Thread, channel: string, ts: string, current: () => boolean) => {
    if (thread.verify && !(await audience?.(channel))) return;
    if (!current()) return;
    thread.verify = false;
    // Slack may apply a timed-out clear after the next successful set. An
    // inherited marker also means the previous process may have died mid-clear.
    const fresh = await markers.remember(channel, ts);
    if (!fresh && !thread.expires) thread.reconcile = retryMs;
    if (!current()) return;
    thread.expires = Date.now() + 120_000;
    try {
      await setStatus(channel, ts, true);
    } catch {
      if (current()) fallback(thread, channel);
    }
  };
  const update = (channelId: string, threadTs: string, messageTs?: string, working = false, verify = false) => {
    if (signal.aborted) return;
    const key = `${channelId}:${threadTs}`;
    const thread: Thread = threads.get(key) ?? { owners: new Set(), fallback: new Set() };
    threads.set(key, thread);
    if (messageTs) {
      if (working) {
        thread.owners.add(messageTs);
        thread.verify = verify;
      } else {
        thread.owners.delete(messageTs);
        thread.fallback.delete(messageTs);
      }
    }
    clearTimeout(thread.timer);
    // Slack clears the status on any reply. Reassert it for remaining owners.
    // Read the latest owners when a queued write runs, including restart cleanup.
    const current = () => !signal.aborted && thread.pending === pending;
    const run = async () => {
      if (!current()) return;
      if (thread.owners.size) await show(thread, channelId, threadTs, current);
      else await clear(thread, channelId, threadTs);
    };
    const pending = (thread.pending ?? Promise.resolve())
      .then(run)
      .catch(() => console.warn("Slack thread status failed."))
      .finally(() => {
        if (thread.pending !== pending || signal.aborted) return;
        thread.pending = undefined;
        const delay = thread.owners.size ? Math.min(refreshMs, thread.reconcile ?? refreshMs) : thread.retry;
        if (thread.owners.size && thread.reconcile) thread.reconcile = Math.min(refreshMs, thread.reconcile * 2);
        if (delay === undefined) threads.delete(key);
        else thread.timer = setTimeout(() => update(channelId, threadTs), delay);
      });
    thread.pending = pending;
  };
  return (frame: unknown) => {
    if (!matchesGateway(frame, address) || frame.kind !== "threadStatus") return false;
    if (frame.ready === true) {
      void markers
        .recover((channel, ts) => {
          if (!threads.has(`${channel}:${ts}`)) update(channel, ts);
        })
        .catch(() => console.warn("Slack thread status recovery failed."));
      return true;
    }
    const { channelId, threadTs, messageTs, working } = frame;
    if (
      frame.botUserId === botUserId &&
      typeof channelId === "string" &&
      slackChannelId.test(channelId) &&
      typeof threadTs === "string" &&
      slackMessageId.test(threadTs) &&
      typeof messageTs === "string" &&
      slackMessageId.test(messageTs) &&
      typeof working === "boolean"
    )
      update(channelId, threadTs, messageTs, working, frame.verify === true);
    return true;
  };
};
