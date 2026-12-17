import { slackMessageId } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { retryCleanup } from "./gateway-reactions";
import type { Inbound } from "./inbound-store";
import type { reactionMarkers } from "./reaction-markers";

export const gatewayStatus = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<unknown>,
  signal: AbortSignal,
) => {
  const active = new Map<string, Inbound>();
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
  const change = (event: Inbound, working: boolean) => {
    if (event.teamId !== address.teamId || !event.botUserId || active.has(event.id) === working) return;
    if (working) active.set(event.id, event);
    else active.delete(event.id);
    const { channelId, threadTs, messageTs, botUserId } = event;
    send({ channelId, threadTs, messageTs, botUserId, working }, () => active.has(event.id) === working);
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
    stopWorking: (event: Inbound) => change(event, false),
    statusReady() {
      if (restored) return;
      restored = true;
      send({ ready: true });
    },
  };
};

type Thread = {
  owners: Set<string>;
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
  refreshMs = 60_000,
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
  const update = (channelId: string, threadTs: string, messageTs?: string, working = false) => {
    if (signal.aborted) return;
    const key = `${channelId}:${threadTs}`;
    const thread: Thread = threads.get(key) ?? { owners: new Set(), fallback: new Set() };
    threads.set(key, thread);
    if (messageTs) {
      if (working) thread.owners.add(messageTs);
      else {
        thread.owners.delete(messageTs);
        thread.fallback.delete(messageTs);
      }
    }
    clearTimeout(thread.timer);
    // Slack clears the status on any reply. Reassert it for remaining owners.
    // Read the latest owners when a queued write runs, including restart cleanup.
    const run = async () => {
      if (signal.aborted || thread.pending !== pending) return;
      if (thread.owners.size) {
        await markers.remember(channelId, threadTs);
        if (!thread.owners.size || signal.aborted) return;
        try {
          await setStatus(channelId, threadTs, true);
        } catch {
          fallback(thread, channelId);
        }
      } else if ((await markers.owns(channelId, threadTs)) && !thread.owners.size && !signal.aborted) {
        try {
          await setStatus(channelId, threadTs, false);
        } finally {
          // A rejected clear expires at Slack. Never retry a stale clear against a later request.
          await markers.forget(channelId, threadTs);
        }
      }
    };
    const pending = (thread.pending ?? Promise.resolve())
      .then(run)
      .catch(() => console.warn("Slack thread status failed."))
      .finally(() => {
        if (thread.pending !== pending || signal.aborted) return;
        thread.pending = undefined;
        if (!thread.owners.size) threads.delete(key);
        else thread.timer = setTimeout(() => update(channelId, threadTs), refreshMs);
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
      update(channelId, threadTs, messageTs, working);
    return true;
  };
};
