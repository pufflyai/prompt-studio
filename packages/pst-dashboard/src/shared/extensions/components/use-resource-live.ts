import type { ResourceLiveResult, ResourceRef, WebviewHostCapabilityParams } from "pst-api-contracts/extension-kernel";
import type { HostEventPublisher } from "pst-extensions/bridge/host";
import { useLayoutEffect, useMemo } from "react";
import { getApiClient } from "@/lib/api";

// A frame owns one slot. Guests cannot supply a project, resource, participant or posting token.
export const createFrameLive = (
  events: HostEventPublisher,
  resource: ResourceRef,
  client = () => getApiClient().live,
) => {
  let active: { id: string; view: ReturnType<ReturnType<typeof getApiClient>["live"]["open"]> } | undefined;
  const close = () => {
    active?.view.close();
    active = undefined;
  };
  const request = async (input: WebviewHostCapabilityParams["resources.live"]): Promise<ResourceLiveResult> => {
    if (input.operation === "open") {
      if (active) return "limited";
      const id = input.id;
      const view = client().open({
        resource,
        visible: input.visible,
        onUpdate: (update) => {
          if (active?.id === id) events.emit({ scope: "resources.live", payload: { id, update } });
        },
      });
      active = { id, view };
      return "sent";
    }
    if (!active || active.id !== input.id) return "unavailable";
    if (input.operation === "close") {
      close();
      return "sent";
    }
    const message = input.message;
    return message.kind === "state" ? active.view.state(message.value) : active.view.event(message.name, message.value);
  };
  return {
    request,
    bind: () => {
      const off = events.onDisconnect(close);
      return () => {
        off();
        close();
      };
    },
  };
};
export const useResourceLive = (
  events: HostEventPublisher,
  projectId: string | undefined,
  extensionId: string,
  resource?: ResourceRef,
) => {
  const { type, id, device, projectId: project, extensionId: owner } = resource ?? {};
  const frame = useMemo(() => {
    if (!projectId || !type || !id || device || owner !== extensionId || (project && project !== projectId)) return;
    return createFrameLive(events, { projectId, extensionId, type, id });
  }, [events, projectId, extensionId, type, id, device, owner, project]);
  useLayoutEffect(() => frame?.bind(), [frame]);
  return frame?.request;
};
