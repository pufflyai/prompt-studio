import type { LiveClientMessage, LiveServerMessage } from "pst-sync-contracts";
import { resourceLivePrefix } from "pst-sync-contracts";
import type { RelayLimits } from "../limits";
import type { RateLimit } from "./rate-limit";

export const createLiveAdmission = (input: {
  limits: RelayLimits;
  allow: RateLimit;
  deviceId: string;
  send: (message: LiveServerMessage) => void;
  close: (code: number) => void;
}) => {
  // Resource controls retry without consuming the ordinary sync reserve or closing its socket.
  const admitResource = (message: LiveClientMessage) => {
    if (message.type === "publish" && message.payload.length > 14336) return false;
    // A single-token bucket must be shared, since it can never refill above one.
    const burst = input.limits.requestBurst;
    if (input.allow(input.deviceId, burst === 1 ? 0 : Math.ceil(burst / 2))) return true;
    if ("requestId" in message && message.requestId)
      input.send({ type: "control-result", requestId: message.requestId, retryAfterMs: 250 });
    return false;
  };
  let retryAt = 0;
  return (message: LiveClientMessage) => {
    if ("topic" in message && message.topic.startsWith(resourceLivePrefix)) return admitResource(message);
    const requestId = "requestId" in message ? message.requestId : undefined;
    if (requestId && Date.now() < retryAt) {
      input.close(1013);
      return false;
    }
    if (input.allow(input.deviceId)) {
      retryAt = 0;
      return true;
    }
    if (!requestId) {
      input.close(1013);
      return false;
    }
    const { requestsPerSecond, requestBurst } = input.limits;
    const retryAfterMs = requestsPerSecond > 0 && requestBurst > 0 ? Math.ceil(1000 / requestsPerSecond) : null;
    retryAt = retryAfterMs === null ? Number.POSITIVE_INFINITY : Date.now() + retryAfterMs;
    input.send({ type: "control-result", requestId, retryAfterMs });
    return false;
  };
};
