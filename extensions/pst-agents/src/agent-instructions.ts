import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { readMemory } from "./memory";
import { readIdentity } from "./profiles";

export const composeAgentInstructions = async (
  storage: ExtensionStorageApi,
  agentId: string,
  snapshot: { identityRevision: string; memoryRevision: string },
) => {
  const [identity, memory] = await Promise.all([
    readIdentity(storage, agentId, snapshot.identityRevision),
    readMemory(storage, agentId, snapshot.memoryRevision),
  ]);
  return [
    `# Instructions (SOUL.md)\n\n${identity.markdown}`,
    `# Project memory (MEMORY.md)\n\n${memory.markdown}`,
  ].join("\n\n");
};
