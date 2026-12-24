import {
  defineCommand,
  definePage,
  type ExtensionContextBase,
  l10n,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { agentActivityView } from "./agent-ui-views";
import { agentsChanged, changed } from "./events";
import { activityPageReference } from "./navigation";
import { controlsPresentation } from "./presentations";
import { createAgent, projectSupervisor, settingsSchema } from "./profiles";
import { supervisorInstructions } from "./supervisor-defaults";

async function availableSupervisor(ctx: ExtensionContextBase) {
  const supervisor = await projectSupervisor(ctx.storage);
  if (supervisor?.deleting) throw new Error("Finish deleting Supervisor before opening it again.");
  if (!supervisor) throw new Error("Supervisor is unavailable. Reopen this page to refresh.");
  if (supervisor.deviceId !== (await ctx.workspaces.getDevice()).deviceId)
    throw new Error("Use the device that runs Supervisor.");
  return supervisor;
}

export const openProjectAgent = defineCommand({
  id: "open",
  title: l10n("agents.open", "Open Supervisor"),
  cli: true,
  palette: [{ group: "Supervisor", icon: "bot" }],
  async run(ctx) {
    if (await projectSupervisor(ctx.storage)) await availableSupervisor(ctx);
    ctx.navigation.open({ kind: "page", page: activityPageReference });
  },
});

// Reading navigation must never create a profile. Only opening Activity
// requests defaults, and concurrent tabs share the same project record.
export const ensureSupervisor = defineCommand({
  id: "ui.activity.ensure",
  title: "Open Supervisor activity",
  params: { harness: params.json() },
  async run(ctx, { harness }) {
    if (await projectSupervisor(ctx.storage)) return (await availableSupervisor(ctx)).id;
    if (!harness) return null;
    let saved: Awaited<ReturnType<typeof createAgent>>;
    try {
      saved = await createAgent(
        ctx,
        { ...settingsSchema.parse({ harness }), identity: supervisorInstructions },
        { startProjectCheck: false },
      );
    } catch (error) {
      if (!(await projectSupervisor(ctx.storage))) throw error;
      return (await availableSupervisor(ctx)).id;
    }
    await changed(ctx, saved.id);
    return saved.id;
  },
});

export const activityPage = definePage({
  id: activityPageReference.id,
  title: l10n("agents.title", "Supervisor"),
  path: "activity",
  params: { thread: { type: "string" }, reply: { type: "string" }, part: { type: "string" } },
  mode: workbenchModes.project,
  main: { kind: "view", view: agentActivityView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const agentStateView = defineComponentView({
  id: "agent-state",
  title: l10n("agents.enabled", "Supervisor On"),
  presentation: controlsPresentation,
  source: {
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
