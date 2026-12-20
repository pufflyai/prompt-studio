import type { WebClient } from "@slack/web-api";
import { type DeliveryTransport, emojiName, type PostResult, slackMessageId } from "./delivery";
import type { reactionMarkers } from "./reaction-markers";
import { platformError, postFailure } from "./slack-errors";

type EyesArgs = { channel: string; timestamp: string; name: string };

export const addEyes = async (
  client: WebClient,
  args: EyesArgs,
  markers: ReturnType<typeof reactionMarkers>,
  warn?: () => void,
) => {
  // The marker proves intent, not that Slack received the add. Replay once per
  // gateway lifetime. Only a fresh marker can encounter someone else's existing eyes.
  const fresh = await markers.remember(args.channel, args.timestamp, warn);
  if (!fresh && !(await markers.owns(args.channel, args.timestamp))) throw new Error("Invalid reaction marker.");
  try {
    await client.reactions.add(args);
  } catch (error) {
    const exists = platformError(error) === "already_reacted";
    if ((fresh && (exists || postFailure(error).kind !== "uncertain")) || platformError(error) === "message_not_found")
      await markers.forget(args.channel, args.timestamp);
    if (!exists) throw error;
  }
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

// A deliberate eyes reaction transfers ownership from the temporary indicator.
export const orderReactions = () => {
  const pending = new Map<string, Promise<unknown>>();
  return <T>(channel: string, ts: string, run: () => Promise<T>) => {
    const key = `${channel}:${ts}`;
    const task = (pending.get(key) ?? Promise.resolve()).then(run, run).finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
    pending.set(key, task);
    return task;
  };
};

export function agentReactions(
  client: WebClient,
  markers: ReturnType<typeof reactionMarkers>,
  bot: string,
  ordered: ReturnType<typeof orderReactions>,
  check: (
    target: import("./delivery").SlackTarget,
    authorize: () => Promise<import("./delivery").DeliveryAuthorization>,
  ) => Promise<PostResult | undefined>,
) {
  const reaction: NonNullable<DeliveryTransport["reaction"]> = async ({
    target,
    emoji,
    action,
    messageTs,
    authorize,
  }) => {
    if (target.botUserId !== bot || !target.threadTs || !emojiName.test(emoji) || !slackMessageId.test(messageTs))
      return { kind: "accessDenied" };
    const run = async (): Promise<PostResult> => {
      const unavailable = await check(target, authorize);
      if (unavailable) return unavailable;
      const args = { channel: target.channelId, timestamp: messageTs, name: emoji };
      try {
        await client.reactions[action](args);
      } catch (error) {
        const failure = reactionFailure(action, error);
        if (failure) return failure;
      }
      if (emoji === "eyes") await markers.forget(args.channel, messageTs);
      return { kind: "delivered", messageId: messageTs };
    };
    return emoji === "eyes" ? ordered(target.channelId, messageTs, run) : run();
  };
  return reaction;
}

function reactionFailure(action: "add" | "remove", error: unknown): PostResult | undefined {
  const reason = platformError(error);
  if (reason === (action === "add" ? "already_reacted" : "no_reaction")) return;
  if (reason === "invalid_name" || reason === "message_not_found" || reason === "too_many_reactions")
    return { kind: "rejected" };
  return postFailure(error);
}
