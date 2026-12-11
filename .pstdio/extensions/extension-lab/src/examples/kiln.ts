import { defineExtension, definePlacement } from "@pstdio/sdk/extensions";
import { definePageExample, webview } from "../definition";

const views = [
  webview("kiln-viewport", "3D viewport"),
  webview("kiln-inspector", "Scene inspector"),
  webview("kiln-timeline", "Dope sheet"),
  webview("kiln-nav", "Kiln project"),
];
const example = definePageExample({
  name: "kiln",
  label: "Kiln",
  icon: "Aperture",
  primary: views[0].ref,
  params: { selection: { type: "string" } },
  chrome: { nav: views[3].ref, sidenav: false, activity: false },
  regionSettings: {
    side: {
      size: { defaultPx: 336, minPx: 240, maxPx: 440 },
      canClose: false,
      alwaysShowTabs: false,
      floatable: false,
    },
    secondary: { size: { defaultPx: 160, minPx: 150, maxPx: 230 }, canClose: false, showHeader: false },
  },
  slots: [
    {
      id: "inspector",
      region: "side",
      item: {
        kind: "view",
        view: views[1].ref,
        presence: "open",
      },
    },
  ],
});
export default defineExtension({
  placements: [
    definePlacement({
      id: "kiln-timeline",
      mode: example.mode.ref,
      region: "secondary",
      item: { kind: "view", view: views[2].ref, presence: "fixed" },
    }),
  ],
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page],
  views: [...views],
  navigationItems: [example.navigation],
});
