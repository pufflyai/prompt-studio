import { defineExtension } from "@pstdio/sdk/extensions";
import { definePageExample, webview } from "../definition";
import { ziplineInspector } from "../zipline-refs";

const board = webview("zipline-board", "Release board");
const inspector = webview("zipline-inspector", "Issue");
const example = definePageExample({
  name: "zipline",
  label: "Zipline",
  icon: "Columns3",
  primary: board.ref,
  params: { selection: { type: "string" } },
  regions: ["main", "side"],
  chrome: { sidenav: false, activity: false },
  regionSettings: { side: { size: { defaultPx: 320, minPx: 220, maxPx: 440 } } },
  // The showcase keeps the inspector hidden until an issue is opened.
  slots: [{ id: ziplineInspector.id, region: "side", item: { kind: "view", view: inspector.ref, presence: "closed" } }],
});
export default defineExtension({
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page],
  views: [board, inspector],
  navigationItems: [example.navigation],
});
