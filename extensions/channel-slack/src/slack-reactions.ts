import { setTimeout as sleep } from "node:timers/promises";
import type { WebClient } from "@slack/web-api";
import { type DeliveryTransport, emojiName, type PostResult, slackMessageId } from "./delivery";
import { reactionMarkers } from "./reaction-markers";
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
  ordered = orderReactions(),
) => {
  let report = warn;
  const absenceDelays = [1000, 2000, 4000, 8000, 16000, 32000, 60000];
  let backoff = 1000;
  while (true) {
    try {
      return await ordered(args.channel, args.timestamp, async () => {
        if (!(await owns())) return false;
        await client.reactions.remove(args);
        return true;
      });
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

// The parent may expire a receipt before this child finishes authorization or the Slack call.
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

// A rejected reservation is never proof of a deliberate reaction. Retry its
// deletion under the message lock when storage is available again.
function chosenReactions(root: string, team: string, bot: string) {
  const saved = reactionMarkers(root, team, bot, "chosen");
  const rejected = new Set<string>();
  const forget = async (channel: string, ts: string) => {
    await saved.forget(channel, ts);
    rejected.delete(`${channel}:${ts}`);
  };
  return {
    ...saved,
    forget,
    async rollback(channel: string, ts: string) {
      rejected.add(`${channel}:${ts}`);
      await forget(channel, ts).catch(() => console.warn("Could not roll back the rejected Slack eyes reservation."));
    },
    async owns(channel: string, ts: string) {
      if (!rejected.has(`${channel}:${ts}`)) return saved.owns(channel, ts);
      await forget(channel, ts).catch(() => undefined);
      return false;
    },
    async remember(channel: string, ts: string) {
      if (rejected.has(`${channel}:${ts}`)) await forget(channel, ts);
      return saved.remember(channel, ts);
    },
  };
}

type CheckWrite = (
  target: import("./delivery").SlackTarget,
  authorize: () => Promise<import("./delivery").DeliveryAuthorization>,
) => Promise<PostResult | undefined>;
function agentReactions(
  client: WebClient,
  markers: ReturnType<typeof reactionMarkers>,
  chosen: ReturnType<typeof chosenReactions>,
  removing: ReturnType<typeof reactionMarkers>,
  signal: AbortSignal,
  bot: string,
  ordered: ReturnType<typeof orderReactions>,
  check: CheckWrite,
) {
  const reaction: NonNullable<DeliveryTransport["reaction"]> = async ({
    target,
    emoji,
    protect,
    action,
    messageTs,
    authorize,
  }) => {
    if (target.botUserId !== bot || !target.threadTs || !emojiName.test(emoji) || !slackMessageId.test(messageTs))
      return { kind: "accessDenied" };
    const args = { channel: target.channelId, timestamp: messageTs, name: emoji };
    const reserve = async () => {
      if (!protect && !(await markers.owns(args.channel, messageTs))) return false;
      const fresh = await chosen.remember(args.channel, messageTs);
      if (!fresh && !(await chosen.owns(args.channel, messageTs))) throw new Error("Invalid reaction override.");
      return fresh;
    };
    const override = async () => {
      // Keep the override through a restart, until the working request ends.
      if (action === "remove") await reserve();
      await markers.forget(args.channel, messageTs);
      await removing.forget(args.channel, messageTs);
    };
    const write = async () => {
      // Persist intent before Slack can accept the add. A crash or lost response
      // must not let temporary cleanup reclaim a deliberate reaction.
      const reserved = emoji === "eyes" && action === "add" ? await reserve().catch(() => null) : false;
      if (reserved === null) return { kind: "rejected" } as const;
      const outcome = await writeReaction(client, args, action);
      if (reserved && outcome && outcome !== "absent" && outcome.kind !== "uncertain")
        await chosen.rollback(args.channel, messageTs);
      return outcome;
    };
    const run = async (): Promise<PostResult | undefined> => {
      const unavailable = await check(target, authorize);
      if (unavailable) return unavailable;
      const outcome = await write();
      if (outcome && outcome !== "absent") return outcome;
      if (outcome === "absent" && emoji === "eyes" && (await markers.owns(args.channel, messageTs))) {
        // no_reaction does not rule out a late temporary add. Suppress replay
        // across restarts without relinquishing ownership to a deliberate add.
        await removing.remember(args.channel, messageTs);
        // Under the message lock only an older deliberate add can own this marker.
        await chosen.forget(args.channel, messageTs);
        return;
      }
      if (emoji === "eyes") await override();
      return { kind: "delivered", messageId: messageTs };
    };
    const result = await ordered(args.channel, messageTs, run).catch(() => ({ kind: "uncertain" }) as const);
    if (result) return result;
    // Leave the queue between checks so a newer deliberate add can supersede removal.
    const wait = (ms: number) => sleep(ms, undefined, { signal });
    const owns = async () => !(await chosen.owns(args.channel, messageTs)) && removing.owns(args.channel, messageTs);
    await wait(1000);
    const removed = await removeEyes(client, args, wait, owns, undefined, ordered);
    if (!removed) return { kind: "uncertain" };
    await ordered(args.channel, messageTs, async () => {
      if (await owns()) await override();
    });
    return { kind: "delivered", messageId: messageTs };
  };
  return reaction;
}

async function writeReaction(
  client: WebClient,
  args: EyesArgs,
  action: "add" | "remove",
): Promise<PostResult | "absent" | undefined> {
  try {
    await client.reactions[action](args);
  } catch (error) {
    const reason = platformError(error);
    if (action === "remove" && reason === "no_reaction") return "absent";
    if (action === "add" && reason === "already_reacted") return;
    if (reason === "invalid_name" || reason === "message_not_found" || reason === "too_many_reactions")
      return { kind: "rejected" };
    return postFailure(error);
  }
}

export function botReactions(
  client: WebClient,
  root: string,
  team: string,
  bot: string,
  signal: AbortSignal,
  check: CheckWrite,
) {
  const markers = reactionMarkers(root, team, bot);
  const chosen = chosenReactions(root, team, bot);
  const removing = reactionMarkers(root, team, bot, "removing");
  const ordered = orderReactions();
  const retries = new Map<string, ReturnType<typeof setTimeout>>();
  signal.addEventListener(
    "abort",
    () => {
      for (const timer of retries.values()) clearTimeout(timer);
      retries.clear();
    },
    { once: true },
  );
  const add = async (args: EyesArgs, key: string, warn?: () => void): Promise<void> => {
    if (
      signal.aborted ||
      (await chosen.owns(args.channel, args.timestamp)) ||
      (await removing.owns(args.channel, args.timestamp))
    )
      return;
    try {
      await addEyes(client, args, markers, warn);
    } catch (error) {
      const result = postFailure(error);
      if (result.kind !== "rateLimited" || signal.aborted) throw error;
      const timer = setTimeout(
        () => {
          void ordered(args.channel, args.timestamp, async () => {
            if (retries.get(key) !== timer) return;
            retries.delete(key);
            await add(args, key, warn);
          }).catch(() => warn?.());
        },
        Math.max(1000, result.retryAfterMs),
      );
      retries.set(key, timer);
    }
  };
  return {
    async recoverReactions(visit: (channel: string, ts: string) => void) {
      await markers.recover(visit);
      await chosen.recover(visit);
      await removing.recover(visit);
    },
    reaction: agentReactions(client, markers, chosen, removing, signal, bot, ordered, check),
    async react(action: "add" | "remove", channel: string, timestamp: string, warn?: () => void) {
      const key = `${channel}:${timestamp}`;
      const args = { channel, timestamp, name: "eyes" };
      if (action === "add") return ordered(channel, timestamp, () => add(args, key, warn));
      // Serialize individual Slack calls, leaving retry waits open to deliberate overrides.
      const owns = async () => {
        clearTimeout(retries.get(key));
        retries.delete(key);
        await removing.forget(channel, timestamp);
        if (await chosen.owns(channel, timestamp)) {
          await markers.forget(channel, timestamp);
          await chosen.forget(channel, timestamp);
          return false;
        }
        return markers.owns(channel, timestamp);
      };
      const removed = await removeEyes(client, args, (ms) => sleep(ms, undefined, { signal }), owns, warn, ordered);
      if (removed) await markers.forget(channel, timestamp);
    },
  };
}
