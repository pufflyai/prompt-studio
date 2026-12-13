import { defineCommand, defineResourceKind, l10n, params } from "@pstdio/sdk/extensions";
import { ownedAgent, selectedAgentId } from "./commands";
import { openSettings } from "./editors";

const routineResource = defineResourceKind({
  id: "agent-routine",
  label: l10n("routines.routine", "Routine"),
  icon: "clock",
});
export const openRoutines = defineCommand({
  id: "routines.open",
  title: l10n("routines.title", "Routines"),
  params: { agentId: params.text({ resolvedFrom: "resource", label: "Supervisor" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));
    const result = await ctx.commands.execute(openSettings.ref, { params: { agentId: agent.id, section: "routines" } });
    if (!result.ok) throw new Error(result.reason);
  },
});
export const routineViews = [];
export const routinePages = [];
export const routineResources = [routineResource];
export const routineViewCommands = [openRoutines];
