import { type ExtensionContextBase, type ExtensionSession, sessionBrowser } from "@pstdio/sdk/extensions";
import { type Agent, agentRef } from "./profiles";

export const agentPageReference = { kind: "page", id: "agent" } as const;
export const agentSetupPageReference = { kind: "page", id: "agent-setup" } as const;

export function openAgent(ctx: ExtensionContextBase, agent: Pick<Agent, "id" | "name">) {
  ctx.navigation.open({ kind: "page", page: agentPageReference, resource: agentRef(ctx, agent) });
}

export function sessionTarget(ctx: ExtensionContextBase, session: ExtensionSession) {
  return {
    kind: "page" as const,
    page: sessionBrowser.pages.session,
    resource: {
      type: "session",
      id: session.id,
      extensionId: "pstdio",
      projectId: ctx.projectId,
      label: session.title,
      device: session.device,
    },
  };
}

export function activitySessionTarget(ctx: ExtensionContextBase, session: ExtensionSession) {
  return { ...sessionTarget(ctx, session), region: "side" as const, open: "preview" as const };
}
