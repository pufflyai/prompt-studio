import type { PlacementTabPresentation } from "@pstdio/sdk/extensions";
import { l10n, viewDataEvents } from "@pstdio/sdk/extensions";
import { sessionNickname } from "./session-nickname";
import { sessionTabActions } from "./tab-actions";

export const conversationTab: PlacementTabPresentation = {
  refreshEvents: [viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged],
  async query(ctx, { renderer }) {
    const resource = renderer.resource;
    const saved = resource?.type === "session" ? await ctx.sessions.get(resource.id) : undefined;
    return {
      label: saved?.title ?? resource?.label ?? l10n("commands.new", "New session"),
      ...(resource?.type === "session" && { tooltip: sessionNickname(resource.id) }),
      ...sessionTabActions(),
    };
  },
};
