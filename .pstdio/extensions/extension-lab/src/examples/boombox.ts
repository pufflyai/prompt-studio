import { defineExtension, definePlacement } from "@pstdio/sdk/extensions";
import { definePageExample, webview } from "../definition";

const views = [
  webview("boombox-playlist", "Lazy Sunday"),
  webview("boombox-player", "Player"),
  webview("boombox-nav", "Boombox"),
  webview("boombox-rail", "Library"),
  webview("boombox-details", "Song details"),
];
const example = definePageExample({
  name: "boombox",
  label: "Boombox",
  icon: "Disc3",
  primary: views[0].ref,
  canFullscreen: false,
  params: { selection: { type: "string" } },
  chrome: { nav: views[2].ref, sidenav: false, activity: views[3].ref },
  regionSettings: {
    side: { size: { defaultPx: 272, minPx: 190, maxPx: 360 }, canClose: false, floatable: false, showHeader: false },
    secondary: { size: { defaultPx: 92, minPx: 92, maxPx: 92 }, canClose: false, resizable: false, showHeader: false },
  },
});
export default defineExtension({
  placements: [
    definePlacement({
      id: "boombox-details",
      mode: example.mode.ref,
      region: "side",
      item: { kind: "view", view: views[4].ref, presence: "fixed" },
    }),
    definePlacement({
      id: "boombox-player",
      mode: example.mode.ref,
      region: "secondary",
      item: { kind: "view", view: views[1].ref, presence: "fixed" },
    }),
  ],
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page],
  views: [...views],
  navigationItems: [example.navigation],
});
