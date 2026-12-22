import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Agent } from "./profiles";
import { agentKey, identityKey, memoryKey, newItem, saveRecords, stageMarkdown } from "./storage";

// Reproduce profiles saved before project-singleton creation; never use the public create path.
export async function seedLegacyAgent(
  ctx: ExtensionContextBase,
  original: Agent,
  input: { id: string; name: string; identity: string; deviceId?: string },
) {
  const identityRevision = crypto.randomUUID();
  const memoryRevision = crypto.randomUUID();
  const agent = {
    ...original,
    id: input.id,
    name: input.name,
    deviceId: input.deviceId ?? original.deviceId,
    configRevision: crypto.randomUUID(),
    identityRevision,
    memoryRevision,
    activeRunId: null,
  };
  const [identity, memory] = await Promise.all([
    stageMarkdown(ctx.storage, input.identity),
    stageMarkdown(ctx.storage, ""),
  ]);
  await saveRecords(ctx.storage, [
    { target: newItem(ctx.storage.records, agentKey(agent.id)), replace: agent },
    {
      target: newItem(ctx.storage.records, identityKey(identityRevision)),
      replace: { agentId: agent.id, createdAt: agent.createdAt, provenance: "user-authored" },
      asset: identity,
    },
    {
      target: newItem(ctx.storage.records, memoryKey(memoryRevision)),
      replace: { agentId: agent.id, revision: memoryRevision, createdAt: agent.createdAt, used: 0, entries: [] },
      asset: memory,
    },
  ]);
  return agent;
}
