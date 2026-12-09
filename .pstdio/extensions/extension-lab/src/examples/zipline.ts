import { defineExtension, definePage, defineStatusBarItem, workbenchSlots } from "@pstdio/sdk/extensions";
import { defineExample, webview } from "../definition";
import { board } from "./zipline-board";

const views = [
  webview("zipline-inspector", "Issue"),
  webview("zipline-workspace", "Workspace"),
  webview("zipline-rail", "Zipline"),
  webview("zipline-dashboard", "Release dashboard"),
];
views.push(webview("zipline-status", "Issue count"));
const example = defineExample({
  name: "zipline",
  label: "Zipline",
  icon: "Columns3",
  primary: board.ref,
  chrome: { sidenav: views[1].ref, activity: views[2].ref },
  regionSettings: {
    sidenav: { size: { defaultPx: 225, minPx: 200, maxPx: 300 }, collapsible: false },
    side: { size: { defaultPx: 360, minPx: 310, maxPx: 440 } },
  },
  slots: [
    {
      id: "inspector",
      region: "side",
      openOn: "page-resource",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "zipline.issue" }],
          view: views[0].ref,
          cardinality: "one",
        },
      },
    },
  ],
  initialResource: false,
});
export default defineExtension({
  statusBarItems: [
    defineStatusBarItem({
      id: "zipline-count",
      view: views.at(-1)!.ref,
      slot: workbenchSlots.statusBarLeading,
      when: { mode: example.mode.ref },
    }),
  ],
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [
    example.homePage,
    example.page,
    definePage({
      id: "zipline-dashboard",
      slots: [],
      path: "zipline-dashboard",
      title: "Release dashboard",
      mode: example.mode.ref,
      main: { kind: "view", view: views[3].ref, cardinality: "one" },
    }),
  ],
  views: [board, ...views],
  navigationItems: [example.navigation],
});
