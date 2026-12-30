import { serviceAddress } from "./http";
import {
  accessTimeoutMs,
  openRelaySocket,
  type RelaySocketHooks,
  type RelaySocketInput,
  staleAttemptMs,
  type TargetedSync,
} from "./relay-socket";

const readAccess = async (input: Pick<RelaySocketInput, "access">, signal: AbortSignal) => {
  const cancelled = Promise.withResolvers<never>();
  const abort = () => cancelled.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    return await Promise.race([input.access(), cancelled.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
};

export const createRelaySocket = (input: RelaySocketInput) => {
  const address = serviceAddress(input.origin);
  let socket: Bun.WebSocket | undefined;
  let socketReady = () => false;
  let dirty = false;
  let running: Promise<void> | undefined;
  const targeted = new Set<Promise<boolean>>();
  let retry: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let retryDone: (() => void) | undefined;
  let connected = false;
  let failSocket: (() => void) | undefined;
  // Fails the current socket; cleared once that socket has closed and its handshake probe ended.
  let failCurrent: ((reason: string) => void) | undefined;
  // When the attempt that has not become ready yet started: reading access, connecting or awaiting ready.
  let pendingSince: number | undefined;
  let reconnectRequested = false;
  let attempt: AbortController | undefined;
  let attemptSignal: AbortSignal = input.signal;
  const drain = async () => {
    const signal = attemptSignal;
    try {
      while (dirty && connected && !signal.aborted && socketReady()) {
        dirty = false;
        await input.synchronize(signal);
      }
    } catch {
      if (!signal.aborted) {
        attempt?.abort();
        input.onDisconnect?.("offline");
        input.onError?.();
      }
      failSocket?.();
    } finally {
      running = undefined;
      input.onStatusChange?.();
    }
  };
  const setConnected = (next: boolean) => {
    const changed = connected !== next;
    connected = next;
    if (changed) input.onStatusChange?.();
  };
  const wake = (synchronize?: TargetedSync) => {
    if (synchronize && connected && !input.signal.aborted && !attemptSignal.aborted && socketReady()) {
      const signal = attemptSignal;
      const work = synchronize(signal);
      if (targeted.has(work)) return;
      targeted.add(work);
      void work
        .then(
          (handled) => {
            if (!handled && !signal.aborted) wake();
          },
          () => {
            if (signal.aborted) return;
            attempt?.abort();
            input.onDisconnect?.("offline");
            input.onError?.();
            failSocket?.();
          },
        )
        .finally(() => {
          targeted.delete(work);
          input.onStatusChange?.();
        });
      input.onStatusChange?.();
      return;
    }
    dirty = true;
    // Renewal keeps connected true while the old attempt drains. The next ready event must run queued work.
    if (connected && !running && !attemptSignal.aborted && socketReady()) running = drain();
  };
  const abort = () => {
    clearTimeout(retry);
    clearTimeout(expiry);
    retryDone?.();
    // Cancellation owns the transport locally; a peer may never reply to a closing handshake.
    // The attempt's admitted synchronization work is still drained by done below.
    socket?.terminate();
    attempt?.abort();
    input.onDisconnect?.("offline");
  };
  input.signal.addEventListener("abort", abort, { once: true });
  const renewConnection = (renewal: boolean) => {
    if (input.signal.aborted || !renewal) return false;
    input.onDisconnect?.("renewal");
    input.onDisconnected?.("renewal");
    retryDone = undefined;
    return true;
  };
  let failures = 0;
  const hooks: RelaySocketHooks = {
    attemptSignal: () => attemptSignal,
    attach(connection, ready, fail) {
      socket = connection;
      socketReady = ready;
      failSocket = fail;
      failCurrent = fail;
    },
    detach(fail) {
      if (failCurrent === fail) failCurrent = undefined;
      if (failSocket === fail) failSocket = undefined;
    },
    setExpiry: (timer) => {
      expiry = timer;
    },
    ready() {
      pendingSince = undefined;
      setConnected(true);
      input.onReady?.();
      failures = 0;
      // Run work queued while disconnected.
      wake();
    },
    message: (message) => (typeof message === "function" ? wake(message) : wake()),
  };
  /** One access read and socket. Resolves whether to renew, or undefined once the owner is closed. */
  const connectOnce = async () => {
    if (!connected) pendingSince ??= Date.now();
    let result: { renewal: boolean; reason?: string } = { renewal: false };
    try {
      const deadline = AbortSignal.timeout(input.timeouts?.accessMs ?? accessTimeoutMs);
      const access = await readAccess(input, AbortSignal.any([attemptSignal, deadline]));
      if (input.signal.aborted) return undefined;
      attemptSignal.throwIfAborted();
      result = await openRelaySocket(input, address, access, hooks);
    } catch (error) {
      if (!attemptSignal.aborted) input.onError?.(error);
    }
    // An unplanned close is a failure too: report it unless the owner closed or replaced this attempt.
    if (!result.renewal && result.reason && !attemptSignal.aborted && !reconnectRequested)
      input.onError?.(new Error(result.reason));
    return result.renewal;
  };
  const goOffline = async () => {
    setConnected(false);
    pendingSince = undefined;
    input.onDisconnect?.("offline");
    input.onDisconnected?.("offline");
    attempt?.abort();
    await running;
    await Promise.allSettled([...targeted]);
    attempt = undefined;
  };
  const done = (async () => {
    while (!input.signal.aborted) {
      if (!attempt) {
        attempt = new AbortController();
        attemptSignal = AbortSignal.any([input.signal, attempt.signal]);
      }
      const renewal = await connectOnce();
      if (renewal === undefined) break;
      const backoff = Promise.withResolvers<void>();
      retryDone = backoff.resolve;
      clearTimeout(expiry);
      if (renewConnection(renewal)) continue;
      await goOffline();
      if (input.signal.aborted) break;
      if (reconnectRequested) {
        reconnectRequested = false;
        retryDone = undefined;
        continue;
      }
      retry = setTimeout(backoff.resolve, Math.min(1000 * 2 ** failures++, 30_000));
      await backoff.promise;
      clearTimeout(retry);
      retryDone = undefined;
    }
    attempt?.abort();
    await running;
    await Promise.allSettled([...targeted]);
    input.signal.removeEventListener("abort", abort);
  })();
  return {
    wake,
    retry() {
      clearTimeout(retry);
      retryDone?.();
      // A retry must also reach an attempt stuck reading access, connecting, or open but not ready. A recent
      // attempt keeps going: automatic retries must not cut short a healthy handshake.
      const staleMs = input.timeouts?.staleMs ?? staleAttemptMs;
      if (!connected && pendingSince !== undefined && Date.now() - pendingSince >= staleMs) {
        reconnectRequested = true;
        if (failCurrent) failCurrent("Relay socket replaced by a retry");
        else attempt?.abort();
      }
      wake();
    },
    reconnect() {
      if (failCurrent) {
        reconnectRequested = true;
        failCurrent("Relay socket replaced by a reconnect");
      }
      retryDone?.();
    },
    done,
    status: () => ({ connected, busy: dirty || !!running || targeted.size > 0 }),
    send: (data: unknown, disposable = false) => {
      if (!connected || input.signal.aborted || socket?.readyState !== WebSocket.OPEN) return false;
      if (disposable && socket.bufferedAmount > 0) return false;
      socket.send(typeof data === "string" ? data : JSON.stringify(data));
      return true;
    },
  };
};

export { createDocumentRelayConnection } from "./document-connection";
