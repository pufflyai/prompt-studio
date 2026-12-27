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
) => ({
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
      pending = undefined;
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
            if (closed) return;
            if (event === "live_ready") {
              ({ token, viewId } = data as { token: string; viewId: string });
              input.onUpdate({ kind: "ready", viewId });
            } else if (event === "live_update") input.onUpdate(data as ResourceLiveUpdate<State, Events>);
            else if (event === "end") reset();
          },
        },
      );
    };
    let pending: State | null | undefined;
    let busy = false;
    const send = async (message: ResourceLiveMessage): Promise<ResourceLiveResult> => {
      if (closed || !token) return "unavailable";
      if (busy) return "limited";
      busy = true;
      try {
        return await request<ResourceLiveResult>(`/v1/projects/${encodeURIComponent(projectId)}/resource-live`, {
          method: "POST",
          body: { token, message },
        });
      } catch {
        return "unavailable";
      } finally {
        busy = false;
        if (pending !== undefined) {
          const value = pending;
          pending = undefined;
          void send({ kind: "state", value });
        }
      }
    };
    connect();
    return {
      get viewId() {
        return viewId;
      },
      state: async (value: State | null): Promise<ResourceLiveResult> => {
        if (closed || !token) return "unavailable";
        if (busy) {
          pending = value;
          return "sent";
        }
        return send({ kind: "state", value });
      },
      event: <Name extends keyof Events & string>(name: Name, value: Events[Name]) =>
        send({ kind: "event", name, value }),
      close() {
        closed = true;
        clearTimeout(retry);
        reset();
      },
    };
  },
});
