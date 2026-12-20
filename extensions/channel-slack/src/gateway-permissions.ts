import type { DeliveryAuthorization } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway } from "./gateway-protocol";
// The gateway asks the worker for permission before writing. Source posts and replies
// check Slack's audience first. Independent sends only need the worker's permission.
export const gatewayWritePermissions = (address: GatewayAddress, write: (frame: Uint8Array) => void) => {
  let closed = false;
  const pending = new Map<string, (permission: DeliveryAuthorization) => void>();
  return {
    check: (correlationId: string) =>
      new Promise<DeliveryAuthorization>((resolve) => {
        if (closed) return resolve("pending");
        // An expired reaction may no longer have a parent waiting for its permission challenge.
        const timer = setTimeout(() => {
          pending.delete(correlationId);
          resolve("pending");
        }, 12000);
        pending.set(correlationId, (permission) => {
          clearTimeout(timer);
          resolve(permission);
        });
        write(encodeGatewayFrame({ version: 1 as const, ...address, kind: "checkWrite", correlationId }));
      }),
    receive(value: unknown) {
      if (!matchesGateway(value, address) || value.kind !== "writePermission") return false;
      if (typeof value.correlationId === "string") {
        const { permission } = value;
        pending.get(value.correlationId)?.(permission === true || permission === "pending" ? permission : false);
        pending.delete(value.correlationId);
      }
      return true;
    },
    close() {
      closed = true;
      for (const resolve of pending.values()) resolve("pending");
      pending.clear();
    },
  };
};
