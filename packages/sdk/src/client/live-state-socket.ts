import {
  type ResourceLiveResult,
  type ResourceLiveValue,
  RUNTIME_WEBSOCKET_PROTOCOL,
  resourceLiveMessageSchema,
  WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX,
} from "pst-api-contracts";
import { type ClientOptions, createRequestHeaders, resolveBaseUrl } from "./request";

type Pending = { resolve(result: ResourceLiveResult): void; timer: ReturnType<typeof setTimeout> };

// One ordered state stream per negotiated view. Acknowledgements bound outstanding work
// without making each movement wait for the preceding round trip.
export function liveStateSocket(options: ClientOptions, project: string, token: string, lost: () => void) {
  const url = new URL(
    `${resolveBaseUrl(options)}/v1/projects/${encodeURIComponent(project)}/resource-live`,
    globalThis.location?.href,
  );
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const credential = createRequestHeaders(options)
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  const protocols: string[] = [RUNTIME_WEBSOCKET_PROTOCOL];
  if (credential) protocols.push(WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX + credential);
  const socket = new WebSocket(url, protocols);
  const ready = Promise.withResolvers<boolean>();
  const pending = new Map<number, Pending>();
  type Work = { message: { kind: "state"; value: ResourceLiveValue | null }; resolve: Pending["resolve"] };
  let clear: Work | undefined;
  let latest: Work | undefined;
  let id = 0;
  let closed = false;
  let opened = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    ready.resolve(false);
    for (const work of pending.values()) {
      clearTimeout(work.timer);
      work.resolve("unavailable");
    }
    pending.clear();
    clear?.resolve("unavailable");
    latest?.resolve("unavailable");
    socket.close();
  };
  const failed = () => {
    if (closed) return;
    close();
    if (opened) lost();
  };
  const deadline = setTimeout(failed, 1500);
  socket.onclose = socket.onerror = failed;
  socket.onopen = () => {
    if (closed) return;
    clearTimeout(deadline);
    opened = true;
    ready.resolve(true);
  };
  socket.onmessage = ({ data }) => {
    try {
      const { id, result } = JSON.parse(data);
      const work = pending.get(id);
      if (!work || !["sent", "limited", "invalid", "unavailable"].includes(result)) return failed();
      clearTimeout(work.timer);
      pending.delete(id);
      work.resolve(result);
      pump();
    } catch {
      failed();
    }
  };
  const pump = () => {
    if (closed || pending.size >= 12) return;
    const work = clear ?? latest;
    if (!work) return;
    if (clear) clear = undefined;
    else latest = undefined;
    pending.set(++id, { resolve: work.resolve, timer: setTimeout(failed, 2000) });
    try {
      socket.send(JSON.stringify({ id, token, message: work.message }));
    } catch {
      failed();
    }
  };
  return {
    ready: ready.promise,
    close,
    async state(value: ResourceLiveValue | null): Promise<ResourceLiveResult> {
      if (!opened || closed) return "unavailable";
      const parsed = resourceLiveMessageSchema.safeParse({ kind: "state", value });
      if (!parsed.success || parsed.data.kind !== "state") return "invalid";
      const message = parsed.data;
      const text = JSON.stringify(message);
      if (new TextEncoder().encode(text).length > 3000) return "invalid";
      return new Promise<ResourceLiveResult>((resolve) => {
        latest?.resolve("limited");
        latest = undefined;
        if (message.value === null) {
          clear?.resolve("limited");
          clear = { message, resolve };
        } else latest = { message, resolve };
        pump();
      });
    },
  };
}
