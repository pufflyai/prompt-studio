import { serviceUrl } from "./http";

const NativeWebSocket = globalThis.WebSocket as unknown as {
  new (url: string | URL, options?: Bun.WebSocketOptions): Bun.WebSocket;
};
export type TargetedSync = (signal: AbortSignal) => Promise<boolean>;

export interface RelaySocketInput {
  origin: string;
  path: string;
  headers?: Record<string, string>;
  message: (body: unknown) => "ready" | "changed" | TargetedSync | null;
  access: () => Promise<{ token: string; expiresAt: string }>;
  synchronize: (signal: AbortSignal) => Promise<unknown>;
  signal: AbortSignal;
  /** Receives each failed attempt and each unplanned close, including a clean close the relay started. */
  onError?: (error?: unknown) => void;
  /** Deadlines for a socket that never becomes ready and for a peer that never answers a close. */
  timeouts?: { accessMs?: number; readyMs?: number; closeMs?: number; probeMs?: number; staleMs?: number };
  onDisconnected?: (reason: "renewal" | "offline") => void;
  /** Probes a refused upgrade and resolves its HTTP status when known. */
  onHandshakeError?: (access: { token: string; expiresAt: string }, signal: AbortSignal) => Promise<number | void>;
  /** The relay refused an upgrade: the next access read must not reuse the refused token. */
  discardAccess?: () => void;
  /** Runs when the connection opens or closes, or a synchronization run ends. */
  onStatusChange?: () => void;
  onReady?: () => void;
  onDisconnect?: (reason: "renewal" | "offline") => void;
}

const readyTimeoutMs = 30_000;
const closeTimeoutMs = 5_000;
const probeTimeoutMs = 10_000;
// Device and relay clocks agree on a lease's end only to within a few seconds, even after skew correction.
const leaseEndLeewayMs = 10_000;
// Access renewal retries transient manager failures; past this the attempt fails and backs off, even while renewing.
export const accessTimeoutMs = 120_000;
// A manual retry replaces a connection attempt only once it has been pending this long.
export const staleAttemptMs = 5_000;

const watchSocketErrors = (
  connection: Bun.WebSocket,
  handshakeError: () => Promise<void> | undefined,
  failed: () => void,
) => {
  let opened = false;
  let handling: Promise<void> | undefined;
  connection.addEventListener("open", () => {
    opened = true;
  });
  connection.addEventListener("error", () => {
    if (handling) return;
    handling = (async () => {
      try {
        if (!opened) await handshakeError();
      } finally {
        failed();
      }
    })().catch(() => {});
  });
  return () => handling;
};

type RelayAccess = Awaited<ReturnType<RelaySocketInput["access"]>>;
export interface RelaySocketHooks {
  attemptSignal: () => AbortSignal;
  /** The socket is current: it may be sent to, failed by retry and reconnect, and drained when ready. */
  attach: (connection: Bun.WebSocket, ready: () => boolean, fail: (reason?: string) => void) => void;
  detach: (fail: (reason?: string) => void) => void;
  setExpiry: (timer: ReturnType<typeof setTimeout>) => void;
  ready: () => void;
  message: (message: "changed" | TargetedSync) => void;
}

/** Runs one socket until it closes. Resolves whether the lease ended (renew) and why the socket closed. */
export const openRelaySocket = async (
  input: RelaySocketInput,
  address: string,
  access: RelayAccess,
  hooks: RelaySocketHooks,
) => {
  let renewal = false;
  let reason: string | undefined;
  const expiresAt = Date.parse(access.expiresAt);
  if (!(expiresAt > Date.now())) throw new Error("Relay access has expired");
  const url = serviceUrl(address, input.path);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const closed = Promise.withResolvers<void>();
  const connection = new NativeWebSocket(url, {
    headers: { ...input.headers, authorization: `Bearer ${access.token}` },
  });
  let ready = false;
  let failed = false;
  let closing: ReturnType<typeof setTimeout> | undefined;
  const probe = new AbortController();
  const shut = (why: string) => {
    reason ??= why;
    if (closing || connection.readyState === WebSocket.CLOSED) return;
    connection.close();
    // A peer lost with the network never answers the closing handshake, and the socket stays CLOSING without
    // a close event. Drop the transport so the owner can reconnect.
    closing = setTimeout(() => {
      reason = `${reason}; the relay did not answer the close`;
      connection.terminate();
    }, input.timeouts?.closeMs ?? closeTimeoutMs);
  };
  const fail = (why = "Relay socket failed") => {
    failed = true;
    renewal = false;
    probe.abort();
    shut(why);
  };
  hooks.attach(connection, () => ready && connection.readyState === WebSocket.OPEN, fail);
  const readyDeadline = setTimeout(() => {
    if (!ready) fail("Relay socket did not become ready");
  }, input.timeouts?.readyMs ?? readyTimeoutMs);
  const endAccess = () => {
    const remaining = Date.parse(access.expiresAt) - Date.now();
    if (remaining <= 0) {
      renewal = ready && !failed;
      shut("Relay access ended");
      return;
    }
    hooks.setExpiry(setTimeout(endAccess, Math.min(remaining, 2_147_483_647)));
  };
  endAccess();
  connection.addEventListener("message", (event) => {
    let message: ReturnType<typeof input.message>;
    try {
      message = input.message(JSON.parse(String(event.data)));
    } catch {
      fail("Relay sent an unexpected message");
      return;
    }
    if (message === "ready") {
      ready = true;
      hooks.ready();
    } else if (message) hooks.message(message);
  });
  const errors = watchSocketErrors(
    connection,
    // Probe only an upgrade the relay refused, not one closed locally, and never longer than the deadline:
    // the relay that stalled the upgrade can stall the probe too.
    async () => {
      if (failed) return;
      const signal = AbortSignal.any([
        hooks.attemptSignal(),
        probe.signal,
        AbortSignal.timeout(input.timeouts?.probeMs ?? probeTimeoutMs),
      ]);
      const status = await input.onHandshakeError?.(access, signal);
      if (!status) return;
      reason = `Relay refused the live connection; a follow-up request got HTTP ${status}`;
      // Renew only access the relay rejected. Other refusals keep a valid token, so reconnects do not wait on renewal.
      if (status === 401 || status === 403) input.discardAccess?.();
    },
    () => {
      fail();
      closed.resolve();
    },
  );
  connection.addEventListener("close", (event) => {
    // The relay ends the lease by its own clock. Renew then, with new access rather than the expired token.
    if (event.code === 1008 && ready && !failed && Date.now() >= expiresAt - leaseEndLeewayMs) {
      renewal = true;
      input.discardAccess?.();
    }
    reason ??= `Relay socket closed (${event.code})`;
    closed.resolve();
  });
  await closed.promise;
  clearTimeout(readyDeadline);
  clearTimeout(closing);
  // A failed upgrade can close before its authenticated error-body probe finishes.
  await errors();
  hooks.detach(fail);
  return { renewal, reason };
};
