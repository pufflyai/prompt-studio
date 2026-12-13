import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";

const agentId = params.text({ required: true, resolvedFrom: "resource", label: l10n("agents.agent", "Supervisor") });
const revision = params.text({ required: true, label: l10n("agents.expectedRevision", "Current revision") });

const stateShow = defineCommand({
  id: "state.show",
  title: "Show Supervisor On/Off state",
  cli: true,
  params: { agentId },
  run: (ctx, input) => showAgentState(ctx, input.agentId),
});

export const stateSetEnabled = defineCommand({
  id: "state.set-enabled",
  title: "Set Supervisor On/Off state",
  cli: true,
  params: { agentId, enabled: params.boolean({ required: true, label: "On" }), expectedRevision: revision },
  run: (ctx, input) => setAgentEnabled(ctx, input.agentId, input.enabled, input.expectedRevision),
});

export const stateCommands = [stateShow, stateSetEnabled];
