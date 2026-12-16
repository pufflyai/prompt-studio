import type { AgentClient } from "@pstdio/sdk/client";
import { collectPages } from "@pstdio/sdk/client";

export const loadAgents = async (agents: Pick<AgentClient, "query">, projectId?: string, signal?: AbortSignal) =>
  collectPages((page) => agents.query(projectId, page), signal);
