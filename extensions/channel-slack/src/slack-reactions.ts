import type { WebClient } from "@slack/web-api";
import type { reactionMarkers } from "./reaction-markers";
import { platformError, postFailure } from "./slack-errors";

type EyesArgs = { channel: string; timestamp: string; name: string };

export const addEyes = async (
  client: WebClient,
  args: EyesArgs,
  markers: ReturnType<typeof reactionMarkers>,
  warn?: () => void,
) => {
  // The new inbox commit is the one-shot guard. Start both operations
  // immediately. Cleanup is serialized behind them, including on a lost response.
  const [marker, write] = await Promise.allSettled([
    markers.remember(args.channel, args.timestamp, warn),
    client.reactions.add(args),
  ]);
  if (marker.status === "rejected") throw marker.reason;
  if (write.status === "fulfilled") return;
  const error = write.reason;
  const exists = platformError(error) === "already_reacted";
  if (marker.value && (exists || postFailure(error).kind !== "uncertain"))
    await markers.forget(args.channel, args.timestamp);
  if (!exists) throw error;
};

// A terminal message has no later worker pass. Removal is idempotent,
// so back off independently until Slack recovers or the gateway closes.
export const removeEyes = async (
  client: WebClient,
  args: EyesArgs,
  wait: (ms: number) => Promise<void>,
  owns: () => Promise<boolean>,
  warn?: () => void,
) => {
  let report = warn;
  const absenceDelays = [1000, 2000, 4000, 8000, 16000, 32000, 60000];
  let backoff = 1000;
  while (true) {
    try {
      if (!(await owns())) return false;
      await client.reactions.remove(args);
      return true;
    } catch (error) {
      const reason = platformError(error);
      if (reason === "message_not_found" || (reason === "no_reaction" && !absenceDelays.length)) return true;
      if (reason === "no_reaction") {
        // An ambiguous add can land after several negative responses. Retain
        // ownership during a bounded reconciliation window across shutdowns.
        await wait(absenceDelays.shift()!);
        continue;
      }
      const failure = postFailure(error);
      if (failure.kind === "rejected") throw error;
      report?.();
      report = undefined;
      const delay = failure.kind === "rateLimited" ? Math.max(failure.retryAfterMs, backoff) : backoff;
      await wait(delay);
      backoff = Math.min(backoff * 2, 300_000);
    }
  }
};
