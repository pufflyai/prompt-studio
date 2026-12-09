import { commandRef, type ExtensionContextBase } from "@pstdio/sdk/extensions";

export const plannerId = "pstdio.planner";
const listTickets = commandRef<{ status: string; limit: number }, { total: number }>({
  extensionId: plannerId,
  id: "list-tickets",
});

type PlannerContext = Pick<ExtensionContextBase, "commands" | "storage">;

async function readPlannerContext(ctx: PlannerContext) {
  const result = await ctx.commands
    .execute(listTickets, { params: { status: "backlog", limit: 1 } })
    .catch(() => undefined);
  const total = result?.ok ? result.value?.total : undefined;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0)
    return "The current project's Planner backlog count is unavailable for this turn.";

  return `Live tool result from this project’s Prompt Studio Planner: backlog ticket count = ${total}. Answer backlog count questions using this live tool result.`;
}

const turnSnapshots = (ctx: Pick<PlannerContext, "storage">) =>
  ctx.storage.collection<{ suffix: string }>("planner-turn-snapshots");

export async function preparePlannerTurn(ctx: PlannerContext, entryId: string) {
  // Keep the lookup text stable for the Hermes idempotency key. The immutable message body lives in Activity.
  const snapshots = turnSnapshots(ctx);
  if (await snapshots.get(entryId)) return;
  const suffix = `\n\n${await readPlannerContext(ctx)}`;
  await snapshots.createIfAbsent(entryId, { suffix });
}

export async function plannerMessageForTurn(ctx: Pick<PlannerContext, "storage">, entryId: string, message: string) {
  // Older queued turns sent only the Activity message body under this same idempotency key.
  const snapshot = await turnSnapshots(ctx).get(entryId);
  return message + (snapshot?.suffix ?? "");
}
