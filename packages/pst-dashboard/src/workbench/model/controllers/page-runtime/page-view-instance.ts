import type { LayoutModel } from "../../registries/layout/layout-model";
import { createPlacement } from "../../registries/layout/layout-operations";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchPagePlacementInput } from "../../registries/pages/page-registry";
import { pageContentContributionId } from "../../registries/views/view-placement";
import type { WorkbenchViewRegistry } from "../../registries/views/view-registry";

export const toWidgetPlacement = (
  input: WorkbenchPagePlacementInput,
  layout: LayoutModel,
  views: WorkbenchViewRegistry,
) => {
  const { resource, page } = input;
  const view = views.getView(input.viewId);
  if (!view) throw new Error(`Workbench page view is not registered: ${input.viewId}`);
  const panel = layout.getWidget(pageContentContributionId(page.id));
  if (!panel) throw new Error(`Workbench page content is not registered: ${page.id}`);
  return {
    pageOwnerLocation: input.pageOwnerLocation,
    ...createPlacement(`workbench.page.${encodeURIComponent(placementIdentityKey(input.identity))}`, panel, {
      viewId: input.viewId,
      title: resource?.label ?? view.title ?? panel.title,
      role: "location",
      closable: false,
      ...(resource ? { resource } : {}),
    }),
    ...(input.section ? { section: input.section } : {}),
    ...(input.position ? { position: input.position } : {}),
    pageContext: input.pageContext,
    placementIdentity: input.identity,
  };
};
