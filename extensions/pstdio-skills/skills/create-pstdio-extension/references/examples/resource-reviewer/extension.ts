import {
  defineCommandPaletteResource,
  defineExtension,
  defineNavigationItem,
  definePage,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { catalog } from "./catalog";
import { commands } from "./commands";
import { itemKind, items, openItem, preview, reviewer } from "./content";

const itemsPage = definePage({
  id: "root",
  title: l10n("review.title", "Resource reviewer"),
  path: "root",
  mode: workbenchModes.project,
  view: items.ref,
});
const reviewPage = definePage({
  id: "review",
  title: l10n("review.title", "Resource reviewer"),
  path: "review",
  mode: workbenchModes.project,
  parent: itemsPage.ref,
  resource: { kinds: [itemKind.ref] },
  view: reviewer.ref,
});

const palette = defineCommandPaletteResource({
  id: "items",
  title: l10n("search.title", "Review items"),
  resourceKind: itemKind.ref,
  query: (_ctx, input) => ({
    items: catalog
      .filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(input.query.toLowerCase()))
      .slice(0, input.limit)
      .map((item) => ({ id: item.id, label: item.label, icon: "file", target: openItem(item.id, input.projectId) })),
  }),
});

export default defineExtension({
  commands: Object.values(commands),
  resourceKinds: [itemKind],
  pages: [itemsPage, reviewPage],
  views: [items, preview, reviewer],
  navigationItems: [
    defineNavigationItem({
      id: "reviewer",
      owner: workbenchModes.project,
      slot: "content",
      group: "Tools",
      label: l10n("reviewer.label", "Resource reviewer"),
      icon: "file",
      action: openItem(catalog[0].id),
    }),
  ],
  commandPaletteResources: [palette],
});
