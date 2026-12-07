import type { NavigationTarget, ResourceRef, workbenchCommands } from "@pstdio/sdk/extensions";
import { resourceKey } from "@pstdio/sdk/extensions";
import { isRecentSessionStatus, type RecentSessionStatus } from "./recent-session-status";

export interface RecentProjectResource {
  id: string;
  title: string;
  icon: string;
  status?: RecentSessionStatus;
  resource: ResourceRef;
  target: NavigationTarget;
}

export const recentProjectResources = (
  items: NonNullable<typeof workbenchCommands.recentResources.result>,
): RecentProjectResource[] =>
  items.map(({ resource, target }) => {
    const status = resource.metadata?.status;
    return {
      id: resourceKey(resource),
      title: resource.label || resource.shorthand || resource.id,
      icon: resource.icon ?? "file",
      ...(resource.type === "session" && isRecentSessionStatus(status) ? { status } : {}),
      resource,
      target,
    };
  });
