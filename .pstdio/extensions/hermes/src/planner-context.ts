import { commandRef, type ExtensionContextBase } from "@pstdio/sdk/extensions";

export const plannerId = "pstdio.planner";
const listTickets = commandRef<{ status: string; limit: number }, { total: number }>({
  extensionId: plannerId,
  id: "list-tickets",
});

type PlannerContext = Pick<ExtensionContextBase, "commands">;
const contextSeparator = "\n\nPrompt Studio Planner context for this turn: ";

export async function readPlannerContext(ctx: PlannerContext) {
  const result = await ctx.commands
    .execute(listTickets, { params: { status: "backlog", limit: 1 } })
    .catch(() => undefined);
  const total = result?.ok ? result.value?.total : undefined;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0)
    return "The current project's Planner backlog count is unavailable for this turn.";

  return `Live tool result from this project’s Prompt Studio Planner: backlog ticket count = ${total}. Answer backlog count questions using this live tool result.`;
}

export async function withPlannerContext(ctx: PlannerContext, message: string) {
  return message + contextSeparator + (await readPlannerContext(ctx));
}

export function withoutPlannerContext(message: string) {
  const start = message.lastIndexOf(contextSeparator);
  return start < 0 ? message : message.slice(0, start);
}
