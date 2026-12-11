import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { loadAgent, requireDevice } from "./profiles";
import { StaleRevision, saveRecords } from "./storage";

export class AgentOff extends Error {
  constructor() {
    super("agent_off: Turn this agent On before starting new work.");
    this.name = "AgentOff";
  }
}

export async function showAgentState(ctx: ExtensionContextBase, agentId: string) {
  const { agent, record } = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, agent);
  return { agentId, enabled: agent.enabled, revision: record.revision };
}

export async function setAgentEnabled(
  ctx: ExtensionContextBase,
  agentId: string,
  enabled: boolean,
  expectedRevision: string,
) {
  const { agent, record } = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, agent);
  if (record.revision !== expectedRevision) throw new StaleRevision();
  // Operational state must not invalidate accepted work or its configuration snapshot.
  await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision, set: { "/enabled": enabled } }]);
  await changed(ctx, agentId).catch(() => undefined);
  return showAgentState(ctx, agentId);
}

export async function requireEnabledAgent(ctx: ExtensionContextBase, agentId: string) {
  const saved = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, saved.agent);
  if (!saved.agent.enabled) throw new AgentOff();
  return saved;
}

// Every fresh admission must pass record.revision as the durable host precondition.
// A worker-local lock cannot fence a retired worker which still has an invocation.
export async function withEnabledAgent<T>(
  ctx: ExtensionContextBase,
  agentId: string,
  operation: (saved: Awaited<ReturnType<typeof requireEnabledAgent>>) => Promise<T>,
) {
  return operation(await requireEnabledAgent(ctx, agentId));
}
