import { defineCommand, definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { create } from "./commands";
import { agentsChanged } from "./events";
import { agentPageReference, agentSetupPageReference, agentsPageReference, openAgent } from "./navigation";
import { agentRef, projectAgents, projectSupervisor, requireLocalProject, settingsSchema } from "./profiles";
import { supervisorInstructions } from "./supervisor-defaults";

export const openProjectAgent = defineCommand({
  id: "open",
  title: l10n("agents.open", "Open Supervisor"),
  cli: true,
  palette: [{ group: "Supervisor", icon: "bot" }],
  async run(ctx) {
    await requireLocalProject(ctx);
    const saved = await projectAgents(ctx.storage);
    if (!saved.length) return ctx.navigation.open({ kind: "page", page: agentSetupPageReference });
    const supervisor = await projectSupervisor(ctx.storage);
    if (supervisor?.deleting) throw new Error("Finish deleting Supervisor before opening it again.");
    if (!supervisor) throw new Error("Supervisor is unavailable. Reopen this page to refresh.");
    if (supervisor.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
      throw new Error("Use the device that runs Supervisor.");
    openAgent(ctx, { ...supervisor, name: "Supervisor" });
  },
});

export const agentHeader = defineView({
  id: "agent-setup",
  title: l10n("agents.title", "Supervisor"),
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
              action: { kind: "page" as const, page: agentSetupPageReference },
            },
          ],
        };
      const supervisor = await projectSupervisor(ctx.storage);
      if (!supervisor || supervisor.deleting || supervisor.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
        return { items: [] };
      return {
        items: [
          {
            id: "open-agent",
            label: openProjectAgent.title,
            icon: "bot",
            action: {
              kind: "page" as const,
              page: agentPageReference,
              resource: agentRef(ctx, { ...supervisor, name: "Supervisor" }),
            },
          },
        ],
      };
    },
  },
});

export const agentSetupView = defineView({
  id: "agent-setup-form",
  title: create.title,
  body: {
    kind: "controls",
    refreshEvents: [agentsChanged],
    async query(ctx) {
      await requireLocalProject(ctx);
      if ((await projectAgents(ctx.storage)).length)
        throw new Error("This project already has Supervisor. Open Supervisor on its assigned device.");
      return {
        params: [
          {
            type: "harness" as const,
            id: "harness",
            name: "Harness and model",
            description: typeof create.description === "string" ? create.description : create.description?.default,
            defaultValue: { harnessId: "" },
          },
        ],
      };
    },
    async onApply(ctx, { values }) {
      const input = { ...settingsSchema.parse(values), identity: supervisorInstructions };
      const outcome = await ctx.commands.execute(create.ref, { params: input });
      if (!outcome.ok) throw new Error(outcome.reason);
      openAgent(ctx, outcome.value);
    },
  },
});

export const agentSetupPage = definePage({
  id: agentSetupPageReference.id,
  title: create.title,
  path: "setup",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  main: { kind: "view", view: agentSetupView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const agentStateView = defineView({
  id: "agent-state",
  title: l10n("agents.enabled", "Supervisor On"),
  body: {
    kind: "controls",
    refreshEvents: [agentsChanged],
    async query(ctx, { renderer }) {
      if (!renderer.resource) throw new Error("Open Supervisor.");
      const state = await showAgentState(ctx, renderer.resource.id);
      return {
        params: [{ id: "enabled", type: "boolean" as const, name: "Supervisor On", defaultValue: state.enabled }],
      };
    },
    async onValueChange(ctx, { renderer, controlId, value }) {
      if (!renderer.resource || controlId !== "enabled" || typeof value !== "boolean")
        throw new Error("Choose Supervisor On.");
      const state = await showAgentState(ctx, renderer.resource.id);
      return setAgentEnabled(ctx, renderer.resource.id, value, state.revision);
    },
  },
});
