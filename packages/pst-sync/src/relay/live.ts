import {
  type LiveProtocolVersion,
  type LiveServerMessage,
  live3ServerMessageSchema,
  liveProtocolHeader,
  liveProtocolVersion,
  liveServerMessageSchema,
  syncErrorSchema,
  syncPath,
  syncProtocolHeader,
  syncProtocolVersion,
} from "pstdio-sync-contracts";
import { createRelaySocket } from "./connection";
import { serviceAddress, serviceUrl } from "./http";
import { createLiveControls } from "./live-controls";

export type LiveTopic = { spaceOwner: string | null; topic: string };
export type LiveEvent =
  | LiveServerMessage
  | { type: "disconnected"; reason: "renewal" | "offline" }
  | ({ type: "subscribed" } & LiveTopic);
const keyOf = (topic: LiveTopic) => JSON.stringify([topic.spaceOwner, topic.topic]);
const liveHeaders = (version: LiveProtocolVersion = liveProtocolVersion) => ({
  [syncProtocolHeader]: String(syncProtocolVersion),
  [liveProtocolHeader]: String(version),
});

// WebSocket errors hide HTTP bodies. Probe only failed handshakes to expose the R29 update message and the status.
const probeHandshake = async (
  input: { origin: string; projectId: string; protocolVersion?: LiveProtocolVersion },
  token: string,
  signal: AbortSignal,
  unsupported: () => void,
) => {
  const response = await fetch(
    serviceUrl(serviceAddress(input.origin), syncPath({ kind: "live", projectId: input.projectId })),
    {
      signal,
      headers: {
        authorization: `Bearer ${token}`,
        ...liveHeaders(input.protocolVersion),
      },
    },
  );
  if (response.status !== 426) {
    await response.body?.cancel();
    return response.status;
  }
  const error = syncErrorSchema.safeParse(await response.json());
  if (error.success && error.data.error === "protocol-unsupported") unsupported();
  return response.status;
};

/** One shared project socket. Desired subscriptions survive reconnect; payloads never do. */
const updatePresence = (
  presence: Map<string, Set<(active: boolean) => void>>,
  readerState: Map<string, boolean>,
  event: Extract<LiveServerMessage, { type: "subscribers" }>,
) => {
  const key = keyOf(event);
  const callbacks = presence.get(key);
  if (!callbacks) return;
  readerState.set(key, event.active);
  for (const callback of callbacks) callback(event.active);
};

const liveStatus = (
  transport: ReturnType<typeof createRelaySocket>,
  controls: ReturnType<typeof createLiveControls>,
  state: { protocolUnsupported: boolean; controlRefused: boolean; renewing: boolean },
) => ({ ...transport.status(), ...state, routingPending: controls.pending() });

interface LiveConnectionInput {
  origin: string;
  projectId: string;
  protocolVersion?: LiveProtocolVersion;
  access: () => Promise<{ token: string; expiresAt: string }>;
  signal: AbortSignal;
  /** Drop old team sync attempts and their keys when the socket lease expires. */
  restartSyncOnRenewal?: boolean;
  /** Receives each failed connection attempt and each unplanned disconnect. */
  onError?: (error?: unknown) => void;
  /** The relay refused an upgrade; the next access read must renew instead of reusing that token. */
  discardAccess?: () => void;
  timeouts?: { accessMs?: number; readyMs?: number; closeMs?: number; probeMs?: number; staleMs?: number };
  onStatusChange?: () => void;
}

const parseServerMessage = (body: unknown, version = liveProtocolVersion as LiveProtocolVersion) =>
  (version === 3 ? live3ServerMessageSchema : liveServerMessageSchema).parse(body);

export const createLiveConnection = (input: LiveConnectionInput) => {
  const controller = new AbortController();
  const signal = AbortSignal.any([input.signal, controller.signal]);
  let protocolUnsupported = false;
  let controlRefused = false;
  let renewing = false;
  const unsupported = () => {
    protocolUnsupported = true;
    controller.abort();
    input.onStatusChange?.();
  };
  const controls = createLiveControls(
    (message) => transport.send(message),
    () => {
      controlRefused = true;
      input.onError?.();
      input.onStatusChange?.();
      controller.abort();
    },
    (message) => {
      if (message.type === "subscribe")
        for (const listener of listeners)
          listener({ type: "subscribed", spaceOwner: message.spaceOwner, topic: message.topic });
    },
  );
  const listeners = new Set<(event: LiveEvent) => void>();
  const presence = new Map<string, Set<(active: boolean) => void>>();
  const readerState = new Map<string, boolean>();
  const calls = new Map<
    string,
    {
      resolve: (result: string) => void;
      reject: (error: Error) => void;
      partial?: (payload: string) => void;
      cleanup: () => void;
    }
  >();
  const handlers = new Map<
    string,
    (
      event: Extract<LiveServerMessage, { type: "invocation" }>,
      signal: AbortSignal,
      partial: (payload: string) => void,
    ) => Promise<string>
  >();
  const invocations = new Map<string, AbortController>();
  const disconnected = (reason: "renewal" | "offline") => {
    renewing = reason === "renewal";
    controls.reset();
    readerState.clear();
    for (const callbacks of presence.values()) for (const callback of callbacks) callback(false);
    for (const call of calls.values()) {
      call.cleanup();
      call.reject(new Error("Device disconnected"));
    }
    calls.clear();
    for (const invocation of invocations.values()) invocation.abort();
    invocations.clear();
    const syncReason = reason === "renewal" && input.restartSyncOnRenewal ? "offline" : reason;
    for (const listener of listeners) listener({ type: "disconnected", reason: syncReason });
  };
  const result = (event: Extract<LiveServerMessage, { type: "result" | "call-error" }>) => {
    const call = calls.get(event.id);
    if (call) {
      if (event.type === "call-error" || event.done) {
        calls.delete(event.id);
        call.cleanup();
        if (event.type === "call-error") call.reject(new Error(`Device call ${event.error}`));
        else call.resolve(event.payload);
      } else call.partial?.(event.payload);
    }
  };
  const invoke = (event: Extract<LiveServerMessage, { type: "invocation" }>) => {
    const handler = handlers.get(JSON.stringify([event.spaceOwner, event.procedure]));
    if (!handler) transport.send({ type: "call-error", id: event.id, error: "unavailable" });
    else {
      const invocation = new AbortController();
      invocations.set(event.id, invocation);
      const partial = (payload: string) => {
        if (!invocation.signal.aborted) transport.send({ type: "result", id: event.id, payload, done: false });
      };
      void Promise.resolve()
        .then(() => handler(event, invocation.signal, partial))
        .then(
          (payload) => {
            if (!invocation.signal.aborted) transport.send({ type: "result", id: event.id, payload, done: true });
          },
          () => {
            if (!invocation.signal.aborted) transport.send({ type: "call-error", id: event.id, error: "failed" });
          },
        )
        .finally(() => invocations.delete(event.id));
    }
  };
  const receive = (event: LiveServerMessage) => {
    if (event.type === "ready") {
      renewing = false;
      controls.ready();
    }
    if (event.type === "control-result") return controls.result(event);
    if (event.type === "subscribers") updatePresence(presence, readerState, event);
    if (event.type === "result" || event.type === "call-error") result(event);
    if (event.type === "cancelled") {
      invocations.get(event.id)?.abort();
      invocations.delete(event.id);
    }
    if (event.type === "invocation") invoke(event);
    for (const listener of listeners) listener(event);
  };
  const transport = createRelaySocket({
    ...input,
    signal,
    path: syncPath({ kind: "live", projectId: input.projectId }),
    headers: liveHeaders(input.protocolVersion),
    message(body) {
      const event = parseServerMessage(body, input.protocolVersion);
      // Mark ready before replaying subscriptions (send requires a ready socket).
      if (event.type === "ready") {
        if (event.protocolVersion !== (input.protocolVersion ?? liveProtocolVersion)) {
          unsupported();
          return null;
        }
        queueMicrotask(() => receive(event));
        return "ready";
      }
      receive(event);
      return null;
    },
    synchronize: async () => {},
    onDisconnected: disconnected,
    onHandshakeError: (access, signal) => probeHandshake(input, access.token, signal, unsupported),
  });
  const retain = controls.retain;
  return {
    signal,
    done: transport.done,
    // Routing admission is sampled separately from a document owner's synchronization work.
    status: () => liveStatus(transport, controls, { protocolUnsupported, controlRefused, renewing }),
    retry: transport.retry,
    reconnect: transport.reconnect,
    close: () => controller.abort(),
    listen(listener: (event: LiveEvent) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribe(topic: LiveTopic) {
      return retain(`subscribe:${keyOf(topic)}`, { type: "subscribe", ...topic }, { type: "unsubscribe", ...topic });
    },
    discover(spaceOwner: string | null) {
      return retain(`discover:${spaceOwner}`, { type: "discover", spaceOwner }, { type: "undiscover", spaceOwner });
    },
    follow(topic: LiveTopic, callback: (active: boolean) => void) {
      const key = keyOf(topic);
      const callbacks = presence.get(key) ?? new Set();
      callbacks.add(callback);
      presence.set(key, callbacks);
      callback(readerState.get(key) ?? false);
      const release = retain(`follow:${key}`, { type: "follow", ...topic }, { type: "unfollow", ...topic });
      return () => {
        callbacks.delete(callback);
        if (!callbacks.size) presence.delete(key);
        if (!callbacks.size) readerState.delete(key);
        release();
      };
    },
    publish(topic: LiveTopic, payload: string) {
      return transport.send({ type: "publish", ...topic, payload });
    },
    register(topic: LiveTopic, handler: NonNullable<ReturnType<typeof handlers.get>>) {
      const key = keyOf(topic);
      if (handlers.has(key)) throw new Error("Procedure already registered");
      handlers.set(key, handler);
      const release = retain(
        `register:${key}`,
        { type: "register", spaceOwner: topic.spaceOwner, procedure: topic.topic },
        { type: "unregister", spaceOwner: topic.spaceOwner, procedure: topic.topic },
      );
      return () => {
        handlers.delete(key);
        release();
      };
    },
    call(input: {
      deviceId: string;
      procedure: string;
      spaceOwner: string | null;
      payload: string;
      signal: AbortSignal;
      partial?: (payload: string) => void;
    }) {
      input.signal.throwIfAborted();
      const id = crypto.randomUUID();
      const result = Promise.withResolvers<string>();
      const cancel = () => {
        calls.delete(id);
        cleanup();
        transport.send({ type: "cancel", id });
        result.reject(input.signal.reason);
      };
      const cleanup = () => input.signal.removeEventListener("abort", cancel);
      calls.set(id, { ...result, cleanup, partial: input.partial });
      input.signal.addEventListener("abort", cancel, { once: true });
      if (
        !transport.send({
          type: "call",
          id,
          deviceId: input.deviceId,
          procedure: input.procedure,
          spaceOwner: input.spaceOwner,
          payload: input.payload,
        })
      ) {
        calls.delete(id);
        cleanup();
        result.reject(new Error("Device disconnected"));
      }
      return result.promise;
    },
  };
};
export type LiveConnection = ReturnType<typeof createLiveConnection>;
export type SubscribeDocument = (spaceOwner: string | null, documentId: string) => void;
