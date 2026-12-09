import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { CompositesGallery, PanelsGallery } from "../gallery/foundations/component-gallery";
import { Gallery } from "../gallery-frame";
import { ConversationLibraryExamples } from "./conversation-library";

export default {
  title: "Design system/Showcases/Screens",
  description: "Whole pages composed from many components.",
} satisfies CanvasMeta;

export const ConversationLibrary = {
  description:
    "Real conversation snippets curated from .pstdio-dev sessions. Pick a fixture to preview different tool-call shapes for each Harness.",
  render: () => <Gallery title="Conversation library" example={ConversationLibraryExamples} />,
} satisfies CanvasFrame;

export const Composites = {
  name: "Advanced component gallery",
  fullscreen: true,
  render: () => <Gallery fullscreen example={CompositesGallery} />,
} satisfies CanvasFrame;

export const Panels = {
  name: "Panel gallery",
  fullscreen: true,
  render: () => <Gallery fullscreen example={PanelsGallery} />,
} satisfies CanvasFrame;
