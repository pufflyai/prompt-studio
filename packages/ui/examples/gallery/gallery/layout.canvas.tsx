import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { CanvasExamples } from "./layout/canvas";
import { CanvasGesturesExamples } from "./layout/canvas-gestures";
import { DependencyTimelineExamples } from "./layout/dependency-timeline";
import { ItemSectionExamples } from "./layout/item-section";
import { ResizableSplitLayoutExamples } from "./layout/resizable-split-layout";
import { ResizableSplitLayoutMotionExamples } from "./layout/resizable-split-layout-motion";
import { ScrollAreaExamples } from "./layout/scroll-area";
import { SimpleCardExamples } from "./layout/simple-card";
import { VirtualListExample } from "./layout/virtual-list";

export default {
  title: "Design system/Gallery/Layout",
  description: "Canvas, split layouts, scroll areas, cards, and timelines.",
} satisfies CanvasMeta;

export const Canvas = {
  description:
    "A dotted viewport with fixed timeline-style zoom controls, pan, anchored zoom, keyboard, and touch. Callers own their camera and pass the controlled zoom. minZoom/maxZoom apply to every zoom input (defaults 0.25 and 1). Mark live content or drag targets with data-canvas-control. Focus the canvas and press F to fit or 0 to reset the example camera.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={CanvasExamples} />,
} satisfies CanvasFrame;

export const CanvasGestures = {
  render: () => <Gallery title="Canvas gestures" example={CanvasGesturesExamples} />,
} satisfies CanvasFrame;

export const DependencyTimeline = {
  description:
    "A dependency timeline with milestone sections and collapsible tracks, built on Canvas. Supply item content and section headers; the component owns layout, measured card heights, dependency edges, windowing, and navigation. Callers own data, saved presentation, and actions. Use the exported DependencyTimeline component and TimelineItem/TimelineSection/TimelineTrack types.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={DependencyTimelineExamples} />,
} satisfies CanvasFrame;

export const ItemSection = {
  render: () => <Gallery title="Item section" example={ItemSectionExamples} />,
} satisfies CanvasFrame;

export const ResizableSplitLayout = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResizableSplitLayoutExamples} />,
} satisfies CanvasFrame;

export const ResizableSplitLayoutMotion = {
  description: "Resize a divider, drag it closed, then reopen. The content should fill the restored panel.",
  render: () => <Gallery title="Resizable split layout motion" example={ResizableSplitLayoutMotionExamples} />,
} satisfies CanvasFrame;

export const ScrollArea = {
  description: "Shared scrolling surface. The default xs size uses a 2px thumb with an 8px pointer target.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={ScrollAreaExamples} />,
} satisfies CanvasFrame;

export const SimpleCard = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SimpleCardExamples} />,
} satisfies CanvasFrame;

export const VirtualList = {
  description: "Five thousand rows with a measured visible window; scroll to inspect the complete list.",
  render: () => <VirtualListExample />,
} satisfies CanvasFrame;
