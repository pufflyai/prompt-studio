import { defineExtension, definePlacement } from "@pstdio/sdk/extensions";
import { kilnCommands } from "../apps/kiln-commands";
import { kilnEditor } from "../apps/kiln-editor-view";
import { kilnInspectorView } from "../apps/kiln-inspector-view";
import { kilnSceneView } from "../apps/kiln-scene-view";
import { definePageExample, webview } from "../definition";

const timeline = webview("kiln-timeline", "Dope sheet");
const example = definePageExample({
  name: "kiln",
  label: "Kiln",
  icon: "Aperture",
  primary: kilnEditor.ref,
  params: { selection: { type: "string" } },
  regions: ["main", "secondary"],
  chrome: { sidenav: false, activity: false, status: false },
  regionSettings: {
    secondary: { size: { defaultPx: 190, minPx: 150, maxPx: 320 }, canClose: false, showHeader: false },
  },
});
export default defineExtension({
  commands: Object.values(kilnCommands),
  placements: [
    definePlacement({
      id: "kiln-timeline",
      mode: example.mode.ref,
      region: "secondary",
      item: { kind: "view", view: timeline.ref, presence: "fixed" },
    }),
  ],
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page],
  views: [kilnEditor, kilnSceneView, kilnInspectorView, timeline],
  navigationItems: [example.navigation],
});
