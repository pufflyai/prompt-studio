import { commandRef } from "@pstdio/sdk/extensions";

export interface AgentRunV1 {
  id: string;
  projectId: string;
  agentId: string;
  createdAt: string;
  harness: string;
  workspaceId: string;
  configRevision: string;
  identityRevision: string;
  memoryRevision: string;
  learningPolicyRevision?: string;
  triggerKind?: "manual" | "routine" | "scheduled" | "learning";
  routineId?: string;
  status: "submitting" | "submitted" | "uncertain" | "refused" | "abandoned";
  sessionId: string | null;
  requestId?: string;
  deviceId?: string;
  requestStatus?: "accepted" | "queued" | "running" | "awaiting-input" | "completed" | "failed" | "cancelled";
  exitCause?: string;
}

export const agentsContractVersion = 1;
export interface AgentStateV1 {
  agentId: string;
  enabled: boolean;
  revision: string;
}
export const agentCommands = {
  stateShow: commandRef<{ agentId: string }, AgentStateV1>({ extensionId: "pstdio.agents", id: "state.show" }),
  stateSetEnabled: commandRef<{ agentId: string; enabled: boolean; expectedRevision: string }, AgentStateV1>({
    extensionId: "pstdio.agents",
    id: "state.set-enabled",
  }),
  runsShow: commandRef<{ runId: string }, AgentRunV1>({ extensionId: "pstdio.agents", id: "runs.show" }),
  runsRefresh: commandRef<{ runId: string }, AgentRunV1>({ extensionId: "pstdio.agents", id: "runs.refresh" }),
};
