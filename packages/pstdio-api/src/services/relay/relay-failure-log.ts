import { apiLogger } from "../../lib/logger";

/** One owner's retrying failures: at error, the default level, at most once per interval, and at warn otherwise. */
export const createRelayFailureLog = (intervalMs = 10 * 60_000) => {
  let lastError = Number.NEGATIVE_INFINITY;
  return (entry: Record<string, unknown>, message: string) => {
    const now = Date.now();
    if (now - lastError < intervalMs) return apiLogger.warn(entry, message);
    lastError = now;
    apiLogger.error(entry, message);
  };
};
