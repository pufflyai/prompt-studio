import {
  defineMode,
  defineNavigationItem,
  definePlacement,
  type ExtensionDefinition,
  type LegacyViewMenus,
  type PageContribution,
  type ViewContribution,
  workbenchModes,
} from "@pstdio/sdk/extensions";

// This fixture keeps the format of extensions that were built before composed views and `<Tabs>`. Prompt Studio still runs them.
const defineView = <const View extends Omit<ViewContribution, "ref">>(view: View) => ({
  ...view,
  ref: { kind: "view" as const, id: view.id },
});
const definePage = (page: Omit<PageContribution, "ref" | "panels">) => ({
  ...page,
  ref: { kind: "page" as const, id: page.id },
  panels: {},
});

const content = defineView({
  id: "content",
  title: "Menu content",
  body: { kind: "tree", body: async () => [{ id: "content", label: "Content", nodes: [] }] },
});
const menu = defineView({
  id: "menu",
  title: "Attached menu",
  // Empty native menus are hidden; this fixture exercises controls with real menu content.
  body: {
    kind: "tree",
    body: async () => [{ id: "menu", label: "Menu", nodes: [{ id: "item", label: "Menu item" }] }],
  },
});
const page = definePage({
  id: "menu",
  path: "menu",
  title: "Menu page",
  mode: workbenchModes.project,
  main: { kind: "view", view: content.ref, cardinality: "one" },
  slots: [],
});
// Exercise three-panel layouts independently of the Project mode's available panels.
const mode = defineMode({ id: "panels", label: "Panels", regions: ["main", "side", "secondary"] });
const tools = definePage({
  id: "tools",
  path: "tools",
  title: "Panel tools",
  mode: mode.ref,
  main: { kind: "view", view: content.ref, cardinality: "one" },
  slots: [],
});
const terminal = defineView({
  id: "terminal",
  title: "Open terminal",
  body: { kind: "terminal", session: (ctx) => ({ workspaceId: ctx.workspaceId }) },
});
const chat = defineView({
  id: "chat",
  title: "New session",
  body: { kind: "chat", draftKey: "test", query: () => ({ messages: [] }), onAction: () => {} },
});
const definition: ExtensionDefinition & LegacyViewMenus = {
  modes: [mode],
  placements: [terminal, chat].map((view) =>
    definePlacement({
      id: view.id,
      mode: mode.ref,
      region: "side",
      addableIn: ["main", "side", "secondary"],
      item: { kind: "view", view: view.ref, presence: "closed" },
    }),
  ),
  views: [content, menu, terminal, chat],
  pages: [page, tools],
  navigationItems: [
    defineNavigationItem({
      id: "tools",
      owner: mode.ref,
      label: "Panel tools",
      action: { kind: "page", page: tools.ref },
    }),
    defineNavigationItem({
      id: "menu",
      owner: workbenchModes.project,
      label: "Menu page",
      icon: "PanelsTopLeft",
      action: { kind: "page", page: page.ref },
    }),
  ],
  viewMenus: [
    { id: "attached", ref: { kind: "view-menu", id: "attached" }, owner: content.ref, view: menu.ref, side: "left" },
  ],
};
export default definition;
