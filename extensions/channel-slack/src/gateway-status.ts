import { slackMessageId } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { retryCleanup } from "./gateway-reactions";
import type { reactionMarkers } from "./reaction-markers";
import { platformError, postFailure } from "./slack-errors";
import type { Inbound } from "./status-event";

export const gatewayStatus = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<unknown>,
  signal: AbortSignal,
) => {
  const active = new Map<string, Inbound>();
  const provisional = new Set<string>();
  let restored = false;
  const restoring: Promise<void>[] = [];
  const send = (payload: object, current = () => true) => {
    const sent = retryCleanup(
      async () => {
        if (current()) await write(encodeGatewayFrame({ version: 1, ...address, kind: "threadStatus", ...payload }));
      },
      signal,
      () => console.warn("Could not request Slack thread status."),
    );
    if (!restored) restoring.push(sent);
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
    handles(channel: string, ts: string) {
      return Array.from(active.values()).some((event) => event.channelId === channel && event.messageTs === ts);
    },
    fallback(frame: unknown, add: (event: Inbound) => void) {
      if (!matchesGateway(frame, address) || (frame.kind !== "statusFallback" && frame.kind !== "statusVerified"))
        return false;
      for (const event of active.values()) {
        if (
          (frame.kind === "statusFallback" || event.supervisor) &&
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
      // Never let an orphan sweep overtake a retried owner registration.
      if (!restoring.length) send({ ready: true });
      else void Promise.all(restoring.splice(0)).then(() => send({ ready: true }));
    },
  };
};

type Thread = {
  owners: Set<string>;
  provisional: Set<string>;
  expires?: number;
  retry?: number;
  reconcile?: number;
  ambiguousUntil?: number;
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
      if (signal.aborted || thread.provisional.has(ts) || thread.fallback.has(ts)) continue;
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
  const ambiguous = (thread: Thread) => {
    thread.reconcile = retryMs;
    thread.ambiguousUntil = Date.now() + 120_000;
  };
  const unsupported = (error: unknown) =>
    [
      "unknown_method",
      "deprecated_endpoint",
      "access_denied",
      "not_allowed_token_type",
      "method_not_supported_for_channel_type",
    ].includes(String(platformError(error)));
  const clear = async (thread: Thread, channel: string, ts: string) => {
    thread.retry = undefined;
    if (!(await markers.owns(channel, ts)) || thread.owners.size || signal.aborted) return;
    // A previous process can die before learning whether Slack applied its last request.
    if (!thread.expires) ambiguous(thread);
    thread.expires ??= Date.now() + 120_000;
    try {
      if (Date.now() < thread.expires) await setStatus(channel, ts, false);
    } catch (error) {
      const failure = postFailure(error);
      if (failure.kind === "rejected" || unsupported(error)) return markers.forget(channel, ts);
      if (failure.kind === "uncertain" && !thread.ambiguousUntil) ambiguous(thread);
      thread.retry = failure.kind === "rateLimited" ? Math.max(retryMs, failure.retryAfterMs) : retryMs;
    }
    await settleClear(thread, channel, ts, thread.expires);
  };
  const settleClear = async (thread: Thread, channel: string, ts: string, expires: number) => {
    // A successful retry says nothing about an earlier timed-out set or clear.
    // Keep ownership and back off until the old write can no longer outlive us.
    const remaining = (thread.ambiguousUntil ?? expires) - Date.now();
    if (remaining > 0 && (thread.retry || thread.ambiguousUntil)) {
      thread.retry = Math.min(remaining, Math.max(thread.retry ?? 0, thread.reconcile ?? retryMs));
      if (thread.reconcile) thread.reconcile = Math.min(refreshMs, thread.reconcile * 2);
      return;
    }
    thread.retry = undefined;
    await markers.forget(channel, ts);
  };
  const verified = async (thread: Thread, channel: string, current: () => boolean) => {
    if (!thread.provisional.size) return true;
    const allowed = await audience?.(channel).catch(() => false);
    if (!current()) return false;
    if (allowed) {
      for (const messageTs of thread.provisional)
        write(
          encodeGatewayFrame({
            version: 1,
            ...address,
            kind: "statusVerified",
            botUserId,
            channelId: channel,
            messageTs,
          }),
        );
      thread.provisional.clear();
    }
    return thread.provisional.size < thread.owners.size;
  };
  const show = async (thread: Thread, channel: string, ts: string, current: () => boolean) => {
    if (!(await verified(thread, channel, current)) || !current()) return;
    // Slack may apply a timed-out clear after the next successful set. An
    // inherited marker also means the previous process may have died mid-clear.
    const fresh = await markers.remember(channel, ts);
    if (!fresh && !thread.expires) ambiguous(thread);
    if (!current()) return;
    thread.expires = Date.now() + 120_000;
    try {
      await setStatus(channel, ts, true);
    } catch (error) {
      if (!unsupported(error) && postFailure(error).kind === "uncertain") ambiguous(thread);
      if (current()) fallback(thread, channel);
    }
  };
  const update = (channelId: string, threadTs: string, messageTs?: string, working = false, verify = false) => {
    if (signal.aborted) return;
    const key = `${channelId}:${threadTs}`;
    const thread: Thread = threads.get(key) ?? { owners: new Set(), fallback: new Set(), provisional: new Set() };
    threads.set(key, thread);
    if (messageTs) {
      if (working) {
        thread.owners.add(messageTs);
        if (verify) thread.provisional.add(messageTs);
        else thread.provisional.delete(messageTs);
      } else {
        thread.owners.delete(messageTs);
        thread.provisional.delete(messageTs);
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
