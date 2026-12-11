import { defineCommand, defineView, l10n } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { create } from "./commands";
import { agentsChanged } from "./events";
import { agentPageReference, agentsPageReference, openAgent } from "./navigation";
import { agentRef, projectAgents, requireLocalProject } from "./profiles";

export const openProjectAgent = defineCommand({
  id: "open",
  title: l10n("agents.open", "Open agent"),
  cli: true,
  palette: [{ group: "Agent", icon: "bot" }],
  async run(ctx) {
    await requireLocalProject(ctx);
    const saved = await projectAgents(ctx.storage);
    if (!saved.length) return ctx.navigation.open({ kind: "command", target: { command: create.ref } });
    if (saved.length > 1) return ctx.navigation.open({ kind: "page", page: agentsPageReference });
    if (saved[0]!.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
      throw new Error("Use the device that owns this agent.");
    openAgent(ctx, saved[0]!);
  },
});

export const agentHeader = defineView({
  id: "agent-setup",
  title: l10n("agents.title", "Agent"),
  body: {
    kind: "actionBar",
    refreshEvents: [agentsChanged],
    async query(ctx) {
      await requireLocalProject(ctx);
      const saved = await projectAgents(ctx.storage);
      if (!saved.length)
        return {
          items: [
            {
              id: "setup-agent",
              label: create.title,
              icon: "plus",
              action: { kind: "command" as const, target: { command: create.ref } },
            },
          ],
        };
      if (saved.length > 1 || saved[0]!.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
        return { items: [] };
      return {
        items: [
          {
            id: "open-agent",
            label: openProjectAgent.title,
            icon: "bot",
            action: { kind: "page" as const, page: agentPageReference, resource: agentRef(ctx, saved[0]!) },
          },
        ],
      };
    },
  },
});

export const agentStateView = defineView({
  id: "agent-state",
  title: l10n("agents.enabled", "Agent On"),
  body: {
    kind: "controls",
    refreshEvents: [agentsChanged],
    async query(ctx, { renderer }) {
      if (!renderer.resource) throw new Error("Open the agent.");
      const state = await showAgentState(ctx, renderer.resource.id);
      return { params: [{ id: "enabled", type: "boolean" as const, name: "Agent On", defaultValue: state.enabled }] };
    },
    async onValueChange(ctx, { renderer, controlId, value }) {
      if (!renderer.resource || controlId !== "enabled" || typeof value !== "boolean")
        throw new Error("Choose Agent On.");
      const state = await showAgentState(ctx, renderer.resource.id);
      return setAgentEnabled(ctx, renderer.resource.id, value, state.revision);
    },
  },
});
