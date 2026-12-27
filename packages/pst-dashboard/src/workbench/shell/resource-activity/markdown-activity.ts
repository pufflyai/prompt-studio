import type { ResourceRef } from "@pstdio/sdk/extensions";
import type { MarkdownSelectionAnchor } from "@pstdio/ui/rich-text";
import { useEffect, useState } from "react";
import type { WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { openOwnedViewMenu } from "../../model/controllers/panel-menus/open-view-menu";
import { placesActivity } from "../../renderers/places-activity";
import { viewPresentsResourceActivity } from "../region/resource-activity-presentation";
import { useComposerReferences } from "../resource-links/composer-references";
import { resourceActivityOutbox } from "./resource-activity-outbox";

type Reveal = (anchor: MarkdownSelectionAnchor) => boolean;
const editors = new WeakMap<WorkbenchCore, Map<string, Reveal>>();

export const revealActivityPassage = (
  workbench: WorkbenchCore,
  owner: string | undefined,
  passage: Parameters<Reveal>[0] & { document: string },
) => Boolean(owner && editors.get(workbench)?.get(JSON.stringify([owner, passage.document]))?.(passage));

export const useMarkdownActivity = (
  workbench: WorkbenchCore,
  placement: WorkbenchPanelInstance | undefined,
  document: string,
  shared: boolean,
) => {
  const resource = placement?.resource;
  const references = useComposerReferences(workbench, shared ? resource : undefined, undefined, true);
  const viewId = placement?.viewId;
  const owner = placement?.instanceId;
  const menu =
    viewId &&
    workbench.viewMenus.listViewMenus().find((menu) => menu.ownerViewId === viewId && menu.purpose === "activity");
  const view = viewId ? workbench.views.getView(viewId) : undefined;
  const inline = placesActivity(view) && viewPresentsResourceActivity(workbench, view, resource);
  const activity = shared && resource && workbench.resources.getKind(resource.type, resource.extensionId)?.activity;
  const [allowed, setAllowed] = useState<ResourceRef>();
  useEffect(() => {
    if (!activity || !(menu || inline) || !resource) return;
    let current = true;
    void activity.api.capabilities(resource).then(
      (capabilities) => {
        if (current) setAllowed(capabilities?.comments ? resource : undefined);
      },
      () => {
        if (current) setAllowed(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [activity, menu, inline, resource]);

  if (!owner || !(menu || inline) || !activity || !resource || allowed !== resource) return;
  const key = JSON.stringify([owner, document]);
  return {
    references,
    /** Opens Activity with the comment already shown; a failed save stays there with Retry. */
    publish(input: { body: string; key: string; quote: string; anchor: MarkdownSelectionAnchor }) {
      void resourceActivityOutbox(workbench, resource).send(
        activity.api,
        {
          kind: "comment",
          key: input.key,
          body: input.body,
          quote: input.quote,
          passage: { document, ...input.anchor },
          attachmentIds: [],
        },
        [],
        references,
      );
      if (menu) openOwnedViewMenu(workbench, owner, menu.id);
    },
    registerReveal(reveal: Reveal) {
      let views = editors.get(workbench);
      if (!views) {
        views = new Map();
        editors.set(workbench, views);
      }
      views.set(key, reveal);
      return () => {
        if (views.get(key) === reveal) views.delete(key);
      };
    },
  };
};
