import type { CanvasMeta } from "@pstdio/canvas";
import { installPrismGlobal } from "@pstdio/ui";
import { lazy, Suspense } from "react";
import { Playlist } from "./boombox";
import { SongDetails } from "./boombox-details";
import { BoomboxNav, BoomboxRail } from "./boombox-navigation";
import { BoomboxTransport } from "./boombox-transport";
import { ExampleAppFrame, Region } from "./example-app-frame";
import { KilnNav } from "./kiln-chrome";
import { KilnInspector } from "./kiln-inspector";
import { KilnTimeline } from "./kiln-timeline";
import { KilnViewport } from "./kiln-viewport";
import { MarmaladeCanvas } from "./marmalade/marmalade-canvas";
import { MarmaladeNav, MarmaladeStatus } from "./marmalade/marmalade-chrome";
import { MarmaladeInspectorPanel } from "./marmalade/marmalade-inspector";
import { Inbox, ReadingPane } from "./pigeon";
import { Mailboxes, PigeonStatus } from "./pigeon-navigation";
import { IssueInspector } from "./zipline";
import { ReleaseBoard } from "./zipline-board";

// The rich text editor needs Prism before its module loads, as the Scribble webview does.
const ScribbleDocument = lazy(async () => {
  await installPrismGlobal();
  return { default: (await import("./scribble")).DocumentCanvas };
});

// Canvas has no host preferences, so the layers group keeps its default size for the session.
const canvasInspectorLayout = { size: 240, save: () => {}, error: "", retry: () => {} };

export default {
  title: "Product/Extension Lab/Apps",
  description:
    "Each example's real views in its own theme and sample data, laid out as the host arranges them. Compare with the UI Core showcases from PR #2799. Edits stay in the frame; host-drawn chrome such as tab bars, the Scribble notebook tree and the Marmalade tool rail is omitted.",
  fullscreen: true,
} satisfies CanvasMeta;

export const Boombox = () => (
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
        <Region area="side" bg="bg.panel">
          <SongDetails host={input.host} />
        </Region>
        <Region area="player" bg="bg.panel">
          <BoomboxTransport host={input.host} />
        </Region>
      </>
    )}
  </ExampleAppFrame>
);

export const Pigeon = () => (
  <ExampleAppFrame
    name="pigeon"
    templateColumns="156px 1fr 420px"
    templateRows="1fr 28px"
    templateAreas={`"folders inbox reader" "status status status"`}
  >
    {(input) => (
      <>
        <Region area="folders" bg="bg.panel">
          <Mailboxes host={input.host} />
        </Region>
        <Region area="inbox">
          <Inbox input={input} />
        </Region>
        <Region area="reader">
          <ReadingPane input={input} />
        </Region>
        <Region area="status" bg="transparent">
          <PigeonStatus />
        </Region>
      </>
    )}
  </ExampleAppFrame>
);

export const Zipline = () => (
  <ExampleAppFrame name="zipline" selection="ZIP-142" templateColumns="1fr 320px" templateAreas={`"board inspector"`}>
    {(input) => (
      <>
        <Region area="board">
          <ReleaseBoard input={input} />
        </Region>
        <Region area="inspector" bg="bg.panel">
          <IssueInspector input={input} />
        </Region>
      </>
    )}
  </ExampleAppFrame>
);

export const Kiln = () => (
  <ExampleAppFrame
    name="kiln"
    templateColumns="1fr 336px"
    templateRows="40px 1fr 160px"
    templateAreas={`"nav inspector" "viewport inspector" "timeline inspector"`}
  >
    {(input) => (
      <>
        <Region area="nav">
          <KilnNav />
        </Region>
        <Region area="viewport">
          <KilnViewport input={input} />
        </Region>
        <Region area="timeline" bg="bg.panel">
          <KilnTimeline host={input.host} />
        </Region>
        <Region area="inspector" bg="bg.panel">
          <KilnInspector input={input} />
        </Region>
      </>
    )}
  </ExampleAppFrame>
);

export const Marmalade = () => (
  <ExampleAppFrame
    name="marmalade"
    templateColumns="1fr 320px"
    templateRows="40px 1fr 28px"
    templateAreas={`"nav nav" "canvas inspector" "status status"`}
  >
    {() => (
      <>
        <Region area="nav">
          <MarmaladeNav />
        </Region>
        <Region area="canvas">
          <MarmaladeCanvas />
        </Region>
        <Region area="inspector" bg="bg.panel">
          <MarmaladeInspectorPanel layout={canvasInspectorLayout} />
        </Region>
        <Region area="status" bg="transparent">
          <MarmaladeStatus />
        </Region>
      </>
    )}
  </ExampleAppFrame>
);

export const Scribble = () => (
  <ExampleAppFrame
    name="scribble"
    resource={{ type: "scribble.document", id: "north-star", label: "North star" }}
    templateColumns="1fr"
  >
    {(input) => (
      <Region area="auto">
        <Suspense>
          <ScribbleDocument input={input} />
        </Suspense>
      </Region>
    )}
  </ExampleAppFrame>
);
