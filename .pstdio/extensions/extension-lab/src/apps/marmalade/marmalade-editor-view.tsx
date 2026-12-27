import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { webview } from "../../definition";
import { createMarmaladeDocument } from "./marmalade-document-commands";
import { marmaladeLayersView } from "./marmalade-layers-view";
import { marmaladeProperties } from "./marmalade-properties-view";

/** The canvas is the only React view. Layers, Properties and the document actions are native parts around it. */
export const marmaladeEditor = renderView(webview("marmalade-canvas", "Canvas", ["files.save"]), (body) => (
  <>
    <Panel
      id="layers"
      view={marmaladeLayersView.ref}
      side="left"
      defaultOpen
      toggle="floating"
      size={{ defaultPx: 236, minPx: 180, maxPx: 400 }}
    />
    <Panel
      id="properties"
      view={marmaladeProperties.ref}
      side="right"
      defaultOpen
      toggle="floating"
      size={{ defaultPx: 292, minPx: 240, maxPx: 440 }}
    />
    <Action subject="view" command={createMarmaladeDocument.ref} icon="file-plus" placement="floating" />
    {body}
  </>
));
