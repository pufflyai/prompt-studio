import type { CanvasMeta } from "@pstdio/canvas";
import { NightSky as NightSkyPreview } from "../observatory/observatory.examples";
import { Playlist } from "./boombox";
import { SongDetails } from "./boombox-details";
import { BoomboxNav, BoomboxRail } from "./boombox-navigation";
import { boomboxStore } from "./boombox-state";
import { BoomboxTransport } from "./boombox-transport";
import { ExampleAppFrame, Region } from "./example-app-frame";
import { kilnStore } from "./kiln-state";
import { KilnTimeline } from "./kiln-timeline";
import { KilnViewport } from "./kiln-viewport";
import { MarmaladeCanvas } from "./marmalade/marmalade-canvas";
import { MarmaladeStatus } from "./marmalade/marmalade-chrome";
import { RecordPlayer as RecordPlayerPreview } from "./record-player.examples";

// Frames have no host session; keep their edits in memory so likes, queues and controls respond.
for (const store of [boomboxStore, kilnStore]) store.detach();

export default {
  title: "Extensions/Extension Lab/Apps",
  description:
    "The custom React views of the examples in their own theme and sample data. Native panels around them, such as Layers, Properties and lists, need the host and are left out. Edits stay in memory inside the frame, except Marmalade, whose document edits need the host editing session.",
} satisfies CanvasMeta;

export const Boombox = {
  fullscreen: true,
  render: () => (
    <ExampleAppFrame
      name="boombox"
      templateColumns="48px 1fr 272px"
      templateRows="40px 1fr 92px"
      templateAreas={`"rail nav side" "rail main side" "rail player side"`}
    >
      {(input) => (
        <>
          <Region area="rail">
            <BoomboxRail />
          </Region>
          <Region area="nav">
            <BoomboxNav />
          </Region>
          <Region area="main">
            <Playlist input={input} />
          </Region>
          <Region area="side">
            <SongDetails host={input.host} />
          </Region>
          <Region area="player">
            <BoomboxTransport host={input.host} />
          </Region>
        </>
      )}
    </ExampleAppFrame>
  ),
};

export const Kiln = {
  fullscreen: true,
  render: () => (
    <ExampleAppFrame name="kiln" templateColumns="1fr" templateRows="1fr 190px" templateAreas={`"viewport" "timeline"`}>
      {(input) => (
        <>
          <Region area="viewport">
            <KilnViewport input={input} />
          </Region>
          <Region area="timeline">
            <KilnTimeline host={input.host} />
          </Region>
        </>
      )}
    </ExampleAppFrame>
  ),
};

export const Marmalade = {
  fullscreen: true,
  render: () => (
    <ExampleAppFrame name="marmalade" templateColumns="1fr" templateRows="1fr 28px" templateAreas={`"canvas" "status"`}>
      {() => (
        <>
          <Region area="canvas">
            <MarmaladeCanvas />
          </Region>
          <Region area="status" bg="transparent">
            <MarmaladeStatus />
          </Region>
        </>
      )}
    </ExampleAppFrame>
  ),
};

export const RecordPlayer = {
  name: "Record player",
  description: "Boombox's synthesized audio with play and seek. Local preview data only.",
  render: () => <RecordPlayerPreview />,
};

export const NightSky = {
  name: "Observatory",
  description: "The night sky above the observatory, with its sample data.",
  render: () => <NightSkyPreview />,
};
