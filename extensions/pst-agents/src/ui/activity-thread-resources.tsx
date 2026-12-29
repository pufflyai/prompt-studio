import { Activity } from "@pstdio/ui";
import type { ActivityViewProps } from "./activity-view";
import type { Translate } from "./shared";

function kindName(type: string, t: Translate) {
  switch (type) {
    case "ticket":
      return t("agents.kindTicket", "Ticket");
    case "session":
      return t("agents.kindSession", "Session");
    case "preview":
      return t("agents.kindPreview", "Preview");
    case "pull-request":
      return t("agents.kindPullRequest", "Pull request");
    case "workspace":
      return t("agents.kindWorkspace", "Workspace");
  }
}

export function ThreadResources({ view, threadId }: { view: ActivityViewProps; threadId: string }) {
  const { t, resources, onResource } = view;
  const linked = resources?.get(threadId);
  if (!linked?.length || !onResource) return null;
  return (
    <Activity.Resources
      label={t("agents.linkedResources", "Linked resources")}
      resources={linked.map((resource) => ({ ...resource, kind: kindName(resource.type, t) }))}
      onSelect={onResource}
      moreLabel={(count) => t("agents.moreResources", "Show {{count}} more", { count })}
      lessLabel={t("agents.fewerResources", "Show fewer")}
    />
  );
}
