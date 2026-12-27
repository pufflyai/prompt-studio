import { Panel, renderView } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { kilnInspectorView } from "./kiln-inspector-view";
import { kilnSceneView } from "./kiln-scene-view";

/** Only the 3D viewport is drawn by Kiln. The scene and the inspector are native panels around it. */
export const kilnEditor = renderView(webview("kiln-viewport", "3D viewport"), (body) => (
  <>
    <Panel
      id="scene"
      view={kilnSceneView.ref}
      side="left"
      defaultOpen
      toggle="floating"
      size={{ defaultPx: 208, minPx: 160, maxPx: 360 }}
    />
    <Panel
      id="inspector"
      view={kilnInspectorView.ref}
      side="right"
      defaultOpen
      toggle="floating"
      size={{ defaultPx: 296, minPx: 240, maxPx: 440 }}
    />
    {body}
  </>
));
