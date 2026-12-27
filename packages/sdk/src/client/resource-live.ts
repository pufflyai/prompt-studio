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
  >(input: { resource: ResourceRef; visible: true; onUpdate: (update: ResourceLiveUpdate) => void }) {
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
            } else if (event === "live_update") input.onUpdate(data as ResourceLiveUpdate);
            else if (event === "end") reset();
          },
        },
      );
    };
    const send = async (message: ResourceLiveMessage): Promise<ResourceLiveResult> => {
      if (closed || !token) return "unavailable";
      try {
        return await request<ResourceLiveResult>(`/v1/projects/${encodeURIComponent(projectId)}/resource-live`, {
          method: "POST",
          body: { token, message },
        });
      } catch {
        return "unavailable";
      }
    };
    connect();
    return {
      get viewId() {
        return viewId;
      },
      state: (value: State | null) => send({ kind: "state", value }),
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
