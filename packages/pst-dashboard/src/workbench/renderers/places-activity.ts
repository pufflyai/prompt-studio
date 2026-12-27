import { contributionRefId } from "@pstdio/sdk/extensions";
import type { RegisteredWorkbenchView, WorkbenchCoreContributionContext } from "../model";

/** Whether a view places its resource's Activity itself, and so needs no other. */
export const placesActivity = (view: RegisteredWorkbenchView | undefined) =>
  Boolean(view?.content?.children.some(({ kind }) => kind === "activity"));

/** Whether a view, or a panel in it, includes a tree of the resource's files and links, and so needs no Resources menu. */
export const placesResources = (
  views: WorkbenchCoreContributionContext["views"],
  view: RegisteredWorkbenchView | undefined,
): boolean => {
  const included = (owner: RegisteredWorkbenchView | undefined, kind: "include" | "panel") =>
    (owner?.content?.children ?? []).flatMap((child) =>
      child.kind === kind ? [views.getView(contributionRefId(child.view, owner!.content!.extensionId))] : [],
    );
  return [view, ...included(view, "panel")].some((owner) =>
    included(owner, "include").some((item) => item?.body.kind === "tree"),
  );
};
