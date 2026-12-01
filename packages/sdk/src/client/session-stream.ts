import {
  type ClientOptions,
  createRequestHeaders,
  PstdioApiError,
  type RequestFn,
  resolveBaseUrl,
  resolveClientUrl,
  resolveFetch,
  responseError,
} from "./request";
import { isSessionStreamRejection } from "./session-stream-errors";
import { removeSessionStreamSubscription } from "./session-stream-removal";
import { readSseStream } from "./sse";

export interface SessionStreamListener {
  onEvent(event: string, data: unknown): void;
  onError(error: unknown): void;
}

export type ClientStreamSubscription =
  | { workspace_files: { project_id: string; workspace_id: string } }
  | { resource_activity: { project_id: string; resource: import("../extensions").ResourceRef } }
  | { workspace_diff: { project_id: string; workspace_id: string } }
  | { native_document: { project_id: string; document_key: string; room_id: string } }
  | { text_editing: { project_id: string; token: string } }
  | { retain_session_id: string }
  | { session_id: string }
  | { command: { project_id: string; command_id: string; body: import("pstdio-api-contracts").CommandExecuteBody } };

interface Subscription extends SessionStreamListener {
  input: ClientStreamSubscription;
  started?: Promise<void>;
}

interface Connection {
  controller: AbortController;
  settled: Promise<void>;
  id?: string;
}

type Envelope = { connection_id?: string; subscription_id?: string; data?: unknown };

// The server sends a heartbeat every 8 s. A connection that stays silent for longer than
// this is dead even if the socket never closed, for example after sleep or a stalled proxy.
const STALL_MS = 30_000;

const watchLiveness = (stallMs: number, stalled: () => void) => {
  const interval = Math.min(5_000, stallMs / 2);
  let lastEvent = performance.now();
  let lastTick = lastEvent;
  const timer = setInterval(() => {
    const now = performance.now();
    // A late tick means this client was suspended or blocked, so events may be waiting unread.
    if (now - lastTick > 2 * interval) lastEvent = now;
    lastTick = now;
    if (now - lastEvent < stallMs) return;
    clearInterval(timer);
    stalled();
  }, interval);
  (timer as { unref?: () => void }).unref?.();
  return {
    received: () => {
      lastEvent = performance.now();
    },
    stop: () => clearInterval(timer),
  };
};

// Browsers allow six HTTP/1.1 connections per origin. Every open session shares
// one connection, so a client holds at most the sync stream and this stream.
export const createSessionStreamTransport = (
  request: RequestFn,
  clientOptions: ClientOptions,
  { stallMs = STALL_MS }: { stallMs?: number } = {},
) => {
  const subscriptions = new Map<string, Subscription>();
  let connection: Connection | undefined;
  let retiring: Promise<void> | undefined;

  const retire = (current: Connection) => {
    connection = undefined;
    const drained = current.settled;
    // Publish the actual-read barrier before abort listeners can admit a replacement.
    retiring = drained;
    void drained.then(() => {
      if (retiring !== drained) return;
      retiring = undefined;
      if (subscriptions.size && !connection) open();
    });
    current.controller.abort();
  };

  const subscribe = (connectionId: string, id: string, subscription: Subscription) => {
    subscription.started = request(`/v1/session-stream/${connectionId}/subscriptions`, {
      method: "POST",
      body: { subscription_id: id, ...subscription.input },
    }).then(
      () => {},
      (error: unknown) => {
        if (subscriptions.get(id) !== subscription) return;
        if (isSessionStreamRejection(error) && error.code === "SESSION_STREAM_NOT_FOUND") {
          if (connection) fail(connection, new Error("Session stream no longer exists", { cause: error }));
          return;
        }
        // A failed response can still have created the server subscription.
        // A definitive rejection cannot, so it needs no compensating DELETE.
        release(id, !isSessionStreamRejection(error));
        subscription.onError(error);
      },
    );
  };

  const release = (id: string, notifyServer: boolean) => {
    const started = subscriptions.get(id)?.started;
    subscriptions.delete(id);
    if (!connection) return;
    if (subscriptions.size === 0) {
      retire(connection);
      return;
    }
    if (!notifyServer || !started) return;
    // Subscribe and unsubscribe can travel on different HTTP connections. An
    // unsubscribe that overtook its subscribe would leave a run nobody stops.
    const path = `/v1/session-stream/${connection.id}/subscriptions/${id}`;
    const { signal } = connection.controller;
    void started.then(() => removeSessionStreamSubscription(request, path, signal));
  };

  const dispatch = (current: Connection, event: string, payload: Envelope) => {
    if (connection !== current) return;
    if (event === "connected") {
      current.id = payload.connection_id;
      for (const [id, subscription] of subscriptions) subscribe(current.id!, id, subscription);
      return;
    }
    const subscription = subscriptions.get(payload.subscription_id ?? "");
    if (!subscription) return;
    if (event === "end" || event === "error") release(payload.subscription_id!, false);
    if (event === "error")
      subscription.onError(
        Object.assign(new Error((payload.data as { message: string }).message), {
          code: (payload.data as { code?: string }).code,
        }),
      );
    else subscription.onEvent(event, payload.data);
  };

  const fail = (current: Connection, error: unknown) => {
    if (connection !== current) return;
    const failed = [...subscriptions.values()];
    subscriptions.clear();
    retire(current);
    const failure =
      error instanceof PstdioApiError
        ? error
        : new Error(error instanceof Error ? error.message : String(error), { cause: error });
    for (const subscription of failed) subscription.onError(failure);
  };

  const open = () => {
    const settled = Promise.withResolvers<void>();
    const current: Connection = { controller: new AbortController(), settled: settled.promise };
    const { signal } = current.controller;
    connection = current;
    // Subscribers recover from an error; a connection that silently stops would strand them.
    const liveness = watchLiveness(stallMs, () =>
      fail(current, Object.assign(new Error("Session stream stopped responding"), { code: "session_stream_stalled" })),
    );
    signal.addEventListener("abort", liveness.stop, { once: true });
    const read = async () => {
      const response = await resolveFetch(clientOptions)(
        resolveClientUrl(resolveBaseUrl(clientOptions), "/v1/session-stream"),
        { headers: Object.fromEntries(createRequestHeaders(clientOptions).entries()), signal },
      );
      if (!response.ok) throw await responseError(response);
      if (!response.body) throw new Error("Session stream response has no body");
      await readSseStream(
        response.body,
        ({ event, data }) => {
          liveness.received();
          dispatch(current, event, JSON.parse(data));
        },
        { signal },
      );
      throw new Error("Session stream closed");
    };
    void read()
      .catch((error: unknown) => {
        if (!signal.aborted) fail(current, error);
      })
      .finally(() => {
        liveness.stop();
        settled.resolve();
      });
    return current;
  };

  return {
    subscribe(input: string | ClientStreamSubscription, listener: SessionStreamListener) {
      const id = crypto.randomUUID();
      const subscription = { ...listener, input: typeof input === "string" ? { session_id: input } : input };
      subscriptions.set(id, subscription);
      const current = connection ?? (retiring ? undefined : open());
      if (current?.id) subscribe(current.id, id, subscription);
      return {
        close: () => {
          if (subscriptions.get(id) === subscription) release(id, true);
        },
      };
    },
  };
};
