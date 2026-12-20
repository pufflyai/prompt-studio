import { type ExtensionContextBase, type ExtensionSession, sessionBrowser } from "@pstdio/sdk/extensions";

export const activityPageReference = { kind: "page", id: "activity" } as const;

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
