import { defineView } from "@pstdio/sdk/extensions";
import { Include, Panel } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { kilnInspectorView } from "./kiln-inspector-view";
import { kilnSceneView } from "./kiln-scene-view";

const viewport = webview("kiln-viewport", "3D viewport");

/** Only the 3D viewport is drawn by Kiln. The scene and the inspector are native panels around it. */
export const kilnEditor = defineView({
  ...viewport,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={viewport} />
        <Panel id="scene" side="left" defaultOpen toggle="floating" size={{ defaultPx: 208, minPx: 160, maxPx: 360 }}>
          <Include view={kilnSceneView} />
        </Panel>
        <Panel
          id="inspector"
          side="right"
          defaultOpen
          toggle="floating"
          size={{ defaultPx: 296, minPx: 240, maxPx: 440 }}
        >
          <Include view={kilnInspectorView} />
        </Panel>
      </>
    ),
  },
});
