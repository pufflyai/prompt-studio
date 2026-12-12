import { defineExtension, definePage, l10n } from "@pstdio/sdk/extensions";
import { definePageExample, webview } from "../definition";
import { ziplineInspector } from "../zipline-refs";

const board = webview("zipline-board", "Release board");
const inspector = webview("zipline-inspector", "Issue");
const params = { selection: { type: "string" } } as const;
const example = definePageExample({
  name: "zipline",
  label: "Zipline",
  icon: "Columns3",
  primary: board.ref,
  params,
  regions: ["main", "side"],
  chrome: { sidenav: false, activity: false },
  regionSettings: { side: { size: { defaultPx: 320, minPx: 220, maxPx: 440 } } },
  // The showcase keeps the inspector hidden until an issue is opened.
  slots: [{ id: ziplineInspector.id, region: "side", item: { kind: "view", view: inspector.ref, presence: "closed" } }],
});
const issuePage = definePage({
  id: "zipline-resource",
  title: l10n("pages.zipline", "Zipline"),
  path: "zipline/resource",
  mode: example.mode.ref,
  parent: example.page.ref,
  resource: { kinds: [example.resourceKind.ref] },
  params,
  main: { kind: "view", view: board.ref, cardinality: "one", presentation: "page" },
  slots: [{ id: ziplineInspector.id, region: "side", item: { kind: "view", view: inspector.ref, presence: "open" } }],
});
export default defineExtension({
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page, issuePage],
  views: [board, inspector],
  navigationItems: [example.navigation],
});
