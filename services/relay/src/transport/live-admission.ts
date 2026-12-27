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
  let retryAt = 0;
  return (message: LiveClientMessage) => {
    // Lossy updates cannot consume the reserve for durable requests or close a busy socket.
    if (message.type === "publish" && message.topic.startsWith(resourceLivePrefix))
      return message.payload.length <= 8192 && input.allow(input.deviceId, Math.ceil(input.limits.requestBurst / 2));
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
