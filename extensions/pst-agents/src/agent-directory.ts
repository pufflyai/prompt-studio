import { defineCommand, definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { create, localWorkspaces } from "./commands";
import { agentsChanged } from "./events";
import { agentPageReference, agentSetupPageReference, agentsPageReference, openAgent } from "./navigation";
import { agentRef, projectAgents, projectSupervisor, requireLocalProject, settingsSchema } from "./profiles";

export const openProjectAgent = defineCommand({
  id: "open",
  title: l10n("agents.open", "Open Supervisor"),
  cli: true,
  palette: [{ group: "Agent", icon: "bot" }],
  async run(ctx) {
    await requireLocalProject(ctx);
    const saved = await projectAgents(ctx.storage);
    if (!saved.length) return ctx.navigation.open({ kind: "page", page: agentSetupPageReference });
    const supervisor = await projectSupervisor(ctx.storage);
    if (!supervisor)
      throw new Error("This project has multiple saved legacy agents. Choose one before opening Supervisor.");
    if (supervisor.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
      throw new Error("Use the device that owns this agent.");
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
      if (!supervisor || supervisor.deviceId !== (await ctx.workspaces.getCapacity()).deviceId) return { items: [] };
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
        throw new Error("This project already has an agent. Open the saved agent on its assigned device.");
      const workspaces = await localWorkspaces(ctx);
      return {
        params: [
          { type: "harness" as const, id: "harness", name: "Harness and model", defaultValue: { harnessId: "" } },
          {
            type: "selection" as const,
            id: "workspaceId",
            name: "Workspace",
            defaultValue: workspaces[0]?.id ?? "",
            options: workspaces.map(({ id, label }) => ({ id, name: label })),
          },
          { type: "markdown" as const, id: "identity", name: "Instructions (SOUL.md)", defaultValue: "" },
        ],
      };
    },
    async onApply(ctx, { values }) {
      const input = settingsSchema.extend({ identity: z.string() }).parse(values);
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
