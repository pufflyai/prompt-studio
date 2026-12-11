import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { type Agent, agentRef } from "./profiles";

export const agentsPageReference = { kind: "page", id: "agents" } as const;
export const agentPageReference = { kind: "page", id: "agent" } as const;
export const agentSetupPageReference = { kind: "page", id: "agent-setup" } as const;

export function openAgent(ctx: ExtensionContextBase, agent: Pick<Agent, "id" | "name">) {
  ctx.navigation.open({ kind: "page", page: agentPageReference, resource: agentRef(ctx, agent) });
}
