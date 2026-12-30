import { contributionRefId } from "@pstdio/sdk/extensions";
import type { WorkbenchModePlacementRegistry } from "../../registries/modes/mode-placement-registry";
import type { WorkbenchPageContribution } from "../../registries/pages/page-registry";

const generatedRef = (page: WorkbenchPageContribution) => ({
  kind: "placement" as const,
  extensionId: "pstdio.workbench",
  id: `page/${encodeURIComponent(page.ref.extensionId!)}/${encodeURIComponent(page.ref.id)}`,
});

/** The panel that shows a page's content beside other pages. A page group has no content to show. */
export const portablePagePanel = (page: WorkbenchPageContribution, registry: WorkbenchModePlacementRegistry) => {
  if (!page.view) return undefined;
  const item = page.panelView && registry.getPlacement(page.panelView)?.item;
  const compatible =
    item &&
    contributionRefId(item.kind === "view" ? item.view : item.binding.view) === contributionRefId(page.view) &&
    (page.resource
      ? item.kind === "binding" &&
        page.resource.kinds.every((kind) =>
          item.binding.kinds.some((candidate) => contributionRefId(kind) === contributionRefId(candidate)),
        )
      : item.kind === "view");
  return compatible ? page.panelView! : generatedRef(page);
};

export const registerPortablePagePanel = (
  page: WorkbenchPageContribution,
  registry: WorkbenchModePlacementRegistry,
) => {
  if (page.panelView && registry.getPlacement(page.panelView)?.modeId !== page.modeId)
    throw new Error(`Page "${page.id}" requires a panel view in its mode`);
  const ref = portablePagePanel(page, registry);
  if (!ref || !page.view || registry.getPlacement(ref)) return undefined;
  return registry.registerPlacement({
    id: `workbench.portable.${page.id}`,
    ref,
    modeId: page.modeId,
    region: "side",
    addableIn: [],
    tab: page.tab,
    item: page.resource
      ? { kind: "binding", binding: { ...page.resource, view: page.view } }
      : { kind: "view", view: page.view, presence: "closed" },
  });
};
