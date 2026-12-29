import { defineView } from "@pstdio/sdk/extensions";
import { Action, Include, Panel } from "@pstdio/sdk/extensions/components";
import { webview } from "../../definition";
import { createMarmaladeDocument } from "./marmalade-document-commands";
import { marmaladeLayersView } from "./marmalade-layers-view";
import { marmaladeProperties } from "./marmalade-properties-view";

const canvas = webview("marmalade-canvas", "Canvas", ["files.save"]);

/** The canvas is the only React view. Layers, Properties and the document actions are native parts around it. */
export const marmaladeEditor = defineView({
  ...canvas,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={canvas} />
        <Panel id="layers" side="left" defaultOpen toggle="floating" size={{ defaultPx: 236, minPx: 180, maxPx: 400 }}>
          <Include view={marmaladeLayersView} />
        </Panel>
        <Panel
          id="properties"
          side="right"
          defaultOpen
          toggle="floating"
          size={{ defaultPx: 292, minPx: 240, maxPx: 440 }}
        >
          <Include view={marmaladeProperties} />
        </Panel>
        <Action subject="view" command={createMarmaladeDocument.ref} icon="file-plus" placement="floating" />
      </>
    ),
  },
});
