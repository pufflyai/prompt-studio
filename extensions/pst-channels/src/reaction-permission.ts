import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway } from "./gateway-protocol";
import { allowsInbound, readBinding, readInbound } from "./inbound-store";

// Unlike a post, multiple acknowledgements can be in flight concurrently.
export const reactionPermissions = (address: GatewayAddress, write: (frame: Uint8Array) => void) => {
  const pending = new Map<string, (allowed: boolean) => void>();
  return {
    check(id: string) {
      const correlationId = crypto.randomUUID();
      return new Promise<boolean>((resolve) => {
        const finish = (allowed: boolean) => {
          clearTimeout(timer);
          pending.delete(correlationId);
          resolve(allowed);
        };
        const timer = setTimeout(() => finish(false), 2500);
        pending.set(correlationId, finish);
        write(encodeGatewayFrame({ version: 1, ...address, kind: "authorizeReaction", id, correlationId }));
      });
    },
    receive(frame: unknown) {
      if (!matchesGateway(frame, address) || frame.kind !== "reactionPermission") return false;
      if (typeof frame.correlationId === "string") pending.get(frame.correlationId)?.(frame.allowed === true);
      return true;
    },
  };
};

export const authorizeReaction = async (
  storage: ExtensionStorageApi,
  address: GatewayAddress,
  frame: unknown,
  active: () => Promise<boolean>,
) => {
  if (
    !matchesGateway(frame, address) ||
    frame.kind !== "authorizeReaction" ||
    typeof frame.id !== "string" ||
    !/^[a-f0-9]{64}$/.test(frame.id) ||
    typeof frame.correlationId !== "string"
  )
    return;
  const { value: event } = await readInbound(storage, frame.id);
  if (!event || event.teamId !== address.teamId || !["queued", "submitting", "submitted"].includes(event.status))
    return;
  const [{ value }, current] = await Promise.all([readBinding(storage, event.channelId), active()]);
  const allowed = current && value?.generation === event.generation && allowsInbound(value, event);
  return encodeGatewayFrame({
    version: 1,
    ...address,
    kind: "reactionPermission",
    correlationId: frame.correlationId,
    allowed,
  });
};
