import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { eventRef } from "@pstdio/sdk/extensions";

export const plannerTicketsChanged = eventRef({ extensionId: "pstdio.planner", id: "tickets.changed" });

export const agentsChanged = eventRef<{ agentId: string }>({ extensionId: "pstdio.agents", id: "changed" });

export async function changed(ctx: ExtensionContextBase, agentId: string) {
  await ctx.events.emit(agentsChanged, { agentId }, { refresh: { resourceIds: [agentId], membership: true } });
}
