import { resourceLiveMessageSchema } from "pst-api-contracts";
import type {
  ResourceLiveMessage,
  ResourceLiveResult,
  ResourceLiveUpdate,
  ResourceLiveValue,
  ResourceRef,
} from "../extensions";
import type { RequestFn } from "./request";
import type { createSessionStreamTransport } from "./session-stream";

export const createResourceLiveClient = (
  request: RequestFn,
  transport: ReturnType<typeof createSessionStreamTransport>,
) => {
  const active = new Set<AbortController>();
  const waiting = new Set<() => void>();
  return {
    open<
      State extends ResourceLiveValue = ResourceLiveValue,
      Events extends Record<string, ResourceLiveValue> = Record<string, ResourceLiveValue>,
    >(input: { resource: ResourceRef; visible: true; onUpdate: (update: ResourceLiveUpdate<State, Events>) => void }) {
      const { resource } = input;
      if (!input.visible || !resource.projectId || !resource.extensionId)
        throw new Error("Visible shared resource required");
      const projectId = resource.projectId;
      let token: string | undefined;
      let viewId: string | undefined;
      let closed = false;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let subscription: { close(): void } | undefined;
      const reset = () => {
        sender.cancel();
        token = undefined;
        viewId = undefined;
        subscription?.close();
        if (closed || retry) return;
        input.onUpdate({ kind: "unavailable" });
        if (!closed) retry = setTimeout(connect, 5000);
      };
      const connect = () => {
        retry = undefined;
        subscription = transport.subscribe(
          { resource_live: { resource, project_id: projectId, visible: true } },
          {
            onError: reset,
            onEvent(event, data) {
              if (closed || retry) return;
              if (event === "live_ready") {
                sender.cancel();
                ({ token, viewId } = data as { token: string; viewId: string });
                input.onUpdate({ kind: "ready", viewId });
              } else if (event === "live_update") input.onUpdate(data as ResourceLiveUpdate<State, Events>);
              else if (event === "end") reset();
            },
          },
        );
      };
      const sender = createSender(request, projectId, active, waiting);
      connect();
      return {
        get viewId() {
          return viewId;
        },
        state: (value: State | null) => sender.send(token, { kind: "state", value }),
        event: <Name extends keyof Events & string>(name: Name, value: Events[Name]) =>
          sender.send(token, { kind: "event", name, value }),
        close() {
          closed = true;
          clearTimeout(retry);
          reset();
        },
      };
    },
  };
};

// One in-flight post per view, at most two per client. Retain one clear and one replaceable value.
const createSender = (
  request: RequestFn,
  projectId: string,
  active: Set<AbortController>,
  waiting: Set<() => void>,
) => {
  type Work = { token: string; message: ResourceLiveMessage; resolve: (result: ResourceLiveResult) => void };
  let current: AbortController | undefined;
  let latest: Work | undefined;
  let clear: Work | undefined;
  const release = (controller: AbortController) => {
    if (current !== controller) return;
    active.delete(controller);
    current = undefined;
    if (clear || latest) waiting.add(pump);
    waiting.values().next().value?.();
  };
  const start = async (work: Work) => {
    const controller = new AbortController();
    current = controller;
    active.add(controller);
    // A healthy session stream does not guarantee that a POST will finish.
    const deadline = setTimeout(() => controller.abort(), 2000);
    const { token, message } = work;
    try {
      const result = await request<ResourceLiveResult>(`/v1/projects/${encodeURIComponent(projectId)}/resource-live`, {
        method: "POST",
        body: { token, message },
        signal: controller.signal,
      });
      work.resolve(controller.signal.aborted ? "unavailable" : result);
    } catch {
      work.resolve("unavailable");
    } finally {
      clearTimeout(deadline);
      release(controller);
    }
  };
  const pump = () => {
    if (current || active.size >= 2) return;
    waiting.delete(pump);
    const work = clear ?? latest;
    if (clear) clear = undefined;
    else latest = undefined;
    if (work) void start(work);
  };
  return {
    send: async (token: string | undefined, message: ResourceLiveMessage): Promise<ResourceLiveResult> => {
      if (!token) return "unavailable";
      const parsed = resourceLiveMessageSchema.safeParse(message);
      if (!parsed.success || new TextEncoder().encode(JSON.stringify(parsed.data)).length > 3000) return "invalid";
      return new Promise<ResourceLiveResult>((resolve) => {
        const work = { token, message: parsed.data, resolve };
        if (message.kind === "event") {
          if (current || active.size >= 2 || clear || latest) return resolve("limited");
          void start(work);
          return;
        }
        latest?.resolve("limited");
        latest = undefined;
        if (message.value === null) {
          clear?.resolve("limited");
          clear = work;
        } else latest = work;
        if (!current) {
          waiting.add(pump);
          pump();
        }
      });
    },
    cancel() {
      waiting.delete(pump);
      clear?.resolve("unavailable");
      latest?.resolve("unavailable");
      latest = undefined;
      clear = undefined;
      if (current) {
        current.abort();
        release(current);
      }
    },
  };
};
