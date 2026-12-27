import { type ResourceLiveFrame, resourceLiveFrameSchema } from "pst-api-contracts";
import { openLive, type SyncSpace, sealLive } from "pst-sync/encryption";
import { type LiveClientMessage, type LiveServerMessage, resourceLivePrefix } from "pst-sync-contracts";
import type { createResourceLive } from "../native-documents/resource-live";

export const bindResourceChannel = (
  input: {
    projectId: string;
    deviceId: string;
    send: (message: LiveClientMessage) => boolean;
    subscribe: (topic: string, ready: () => void) => () => void;
  },
  space: SyncSpace,
  resources: ReturnType<typeof createResourceLive>,
) => {
  const receivers = new Map<string, (frame: ResourceLiveFrame, personId: string, deviceId: string) => void>();
  const release = resources.bind(input.projectId, async (resource, receive, ready) => {
    const topic = resourceLivePrefix + (await space.documentId(resource));
    let active = true;
    receivers.set(topic, receive);
    let admitted = false;
    const unsubscribe = input.subscribe(topic, () => {
      if (active) {
        admitted = true;
        ready();
      }
    });
    return {
      available: () => active && admitted,
      close() {
        active = false;
        unsubscribe();
        if (receivers.get(topic) === receive) receivers.delete(topic);
      },
      async send(frame) {
        if (!active || !admitted) return false;
        const bytes = new TextEncoder().encode(JSON.stringify(frame));
        if (bytes.length > 9216) return false;
        const sealed = await sealLive(space, input.deviceId, topic, bytes);
        return active && input.send(sealed);
      },
    };
  });
  return {
    release,
    async receive(message: Extract<LiveServerMessage, { type: "event" }>) {
      const { personId, deviceId, topic } = message;
      const receive = receivers.get(topic);
      if (!receive || !personId || message.spaceOwner !== null || message.payload.length > 14336) return false;
      try {
        const bytes = await openLive(space, message);
        if (bytes.length > 9216 || receivers.get(topic) !== receive) return false;
        const parsed = resourceLiveFrameSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
        if (!parsed.success) return false;
        receive(parsed.data, personId, deviceId);
        return true;
      } catch {
        return false;
      }
    },
  };
};
