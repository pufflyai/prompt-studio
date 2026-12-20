import type { DeliveryAuthorization } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway } from "./gateway-protocol";
// The gateway asks the worker for permission before writing. Source posts and replies
// check Slack's audience first. Independent sends only need the worker's permission.
export const gatewayWritePermissions = (address: GatewayAddress, write: (frame: Uint8Array) => void) => {
  let closed = false;
  let pending: { id: string; resolve(permission: DeliveryAuthorization): void } | undefined;
  return {
    check: (correlationId: string) =>
      new Promise<DeliveryAuthorization>((resolve) => {
        if (closed) return resolve("pending");
        pending = { id: correlationId, resolve };
        write(encodeGatewayFrame({ version: 1 as const, ...address, kind: "checkWrite", correlationId }));
      }),
    receive(value: unknown) {
      if (!matchesGateway(value, address) || value.kind !== "writePermission") return false;
      if (pending && value.correlationId === pending.id) {
        const { permission } = value;
        pending.resolve(permission === true || permission === "pending" ? permission : false);
        pending = undefined;
      }
      return true;
    },
    close() {
      closed = true;
      pending?.resolve("pending");
      pending = undefined;
    },
  };
};
