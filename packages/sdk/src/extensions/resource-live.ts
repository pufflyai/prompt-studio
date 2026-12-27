import type {
  ResourceLiveMessage,
  ResourceLiveResult,
  ResourceLiveUpdate,
  ResourceLiveValue,
} from "pst-api-contracts/extension-kernel";
import type { GuestHost } from "./guest-host";

/** Opt in to presence on the current resource. Close on unmount or when switching to private mode. */
export const openResourceLive = <
  State extends ResourceLiveValue = ResourceLiveValue,
  Events extends Record<string, ResourceLiveValue> = Record<string, ResourceLiveValue>,
>(
  host: GuestHost,
  input: { visible: true; onUpdate: (update: ResourceLiveUpdate<State, Events>) => void },
) => {
  const id = crypto.randomUUID();
  let closed = false;
  const unavailable = () => "unavailable" as const;
  const off = host.onEvent("resources.live", (payload) => {
    const event = payload as { id: string; update: ResourceLiveUpdate<State, Events> };
    if (!closed && event?.id === id) input.onUpdate(event.update);
  });
  const ready = host.call("resources.live", { operation: "open", id, visible: input.visible }).catch(unavailable);
  void ready.then((result) => {
    if (!closed && result !== "sent") input.onUpdate({ kind: "unavailable" });
  });
  const send = async (message: ResourceLiveMessage): Promise<ResourceLiveResult> => {
    if (closed || (await ready) !== "sent" || closed) return "unavailable";
    return host.call("resources.live", { operation: "send", id, message }).catch(unavailable);
  };
  return {
    state: (value: State | null) => send({ kind: "state", value }),
    event: <Name extends keyof Events & string>(name: Name, value: Events[Name]) =>
      send({ kind: "event", name, value }),
    close() {
      if (closed) return;
      closed = true;
      off();
      void host.call("resources.live", { operation: "close", id }).catch(unavailable);
    },
  };
};
