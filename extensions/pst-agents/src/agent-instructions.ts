import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { readMemory } from "./memory";
import { readIdentity } from "./profiles";
import { stageMarkdown } from "./storage";

export const stageAgentInstructions = async (
  storage: ExtensionStorageApi,
  agentId: string,
  snapshot: { identityRevision: string; memoryRevision: string },
) => {
  const [identity, memory] = await Promise.all([
    readIdentity(storage, agentId, snapshot.identityRevision),
    readMemory(storage, agentId, snapshot.memoryRevision),
  ]);
  return stageMarkdown(
    storage,
    [`# Instructions (SOUL.md)\n\n${identity.markdown}`, `# Project memory (MEMORY.md)\n\n${memory.markdown}`].join(
      "\n\n",
    ),
  );
};
