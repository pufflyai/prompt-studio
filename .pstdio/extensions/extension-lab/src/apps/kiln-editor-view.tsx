import { Live, NavigationAction, Panel, renderView, Section } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { readExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { controlKilnPlayback } from "./kiln-commands";
import { kilnInspectorView } from "./kiln-inspector-view";
import { kilnSceneView } from "./kiln-scene-view";

const playback = (action: "first" | "pause" | "play") => ({
  kind: "command" as const,
  target: { command: controlKilnPlayback.ref, params: { action } },
});

/** Only the 3D viewport is drawn by Kiln. The scene, inspector and playback controls are native parts around it. */
export const kilnEditor = renderView(webview("kiln-viewport", "3D viewport"), (body) => (
  <>
    <Panel
      id="scene"
      view={kilnSceneView.ref}
      side="left"
      defaultOpen
      size={{ defaultPx: 208, minPx: 160, maxPx: 360 }}
    />
    <Panel
      id="inspector"
      view={kilnInspectorView.ref}
      side="right"
      defaultOpen
      size={{ defaultPx: 296, minPx: 240, maxPx: 440 }}
    />
    <Live refreshEvents={[examplesChanged]}>
      {async (ctx) => {
        const { playing } = await readExampleState(ctx.storage, "kiln");
        return (
          <Section id="playback" label="Playback">
            <NavigationAction id="first" label="First frame" icon="skip-back" action={playback("first")} />
            <NavigationAction
              id="play"
              label={playing ? "Pause" : "Play"}
              icon={playing ? "pause" : "play"}
              action={playback(playing ? "pause" : "play")}
            />
          </Section>
        );
      }}
    </Live>
    {body}
  </>
));
