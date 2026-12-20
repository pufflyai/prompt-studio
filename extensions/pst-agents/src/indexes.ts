import type { RecordKindDeclarations } from "@pstdio/sdk/extensions";
import { activityModel } from "./activity-model";

export const learningPolicyKey = (agentId: string) => `learning-policy:${agentId}`;

const byAgent = { equality: ["agentId"] };
const history = { indexes: [{ ...byAgent, orderBy: ["createdAt"] }] };
const pins = ["identityRevision", "memoryRevision"].map((pointer) => ({ equality: ["agentId", pointer] }));

export const supervisorStorage = {
  kinds: {
    agents: {
      upgrade: { prefix: "agent:" },
      indexes: [{ orderBy: ["name"] }, { equality: ["deviceId"], orderBy: ["name"] }],
    },
    "identity-revisions": { upgrade: { prefix: "identity:" }, ...history },
    "memory-revisions": { upgrade: { prefix: "memory:" }, ...history },
    "activity-posts": { upgrade: { prefix: "activity-posts:" }, indexes: [byAgent] },
    "agent-runs": {
      upgrade: { prefix: "run:" },
      indexes: [
        ...history.indexes,
        ...pins,
        { equality: ["sessionId", "requestId"] },
        { equality: ["sessionId"], orderBy: ["createdAt"] },
      ],
    },
    routines: { upgrade: { prefix: "routine:" }, indexes: [{ ...byAgent, orderBy: ["nextDueAt"] }] },
    "routine-occurrences": {
      upgrade: { prefix: "occurrence:" },
      indexes: [{ equality: ["routineId"], orderBy: ["dueAt"] }],
    },
    "scheduled-wakes": {
      upgrade: { prefix: "scheduled-wake:" },
      indexes: [byAgent, { equality: ["deviceId"], orderBy: ["createdAt"] }],
    },
    "wake-owner": { upgrade: { prefix: "wake-owner:" } },
    "external-workspaces": { upgrade: { prefix: "external-workspace:" }, indexes: [byAgent, ...pins] },
    "external-thread": { upgrade: { prefix: "external-thread:" } },
    "channel-approvals": { upgrade: { prefix: "external-policy:" }, indexes: [byAgent] },
    // Retain cleanup for the removed learning feature.
    "agent-learning": { upgrade: { prefix: "learning:" }, indexes: [byAgent] },
    "learning-policy": { upgrade: { prefix: "learning-policy:" } },
  } satisfies RecordKindDeclarations,
  readModels: [activityModel],
};
