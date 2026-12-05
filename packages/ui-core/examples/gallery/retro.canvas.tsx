import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ControlsGallery } from "./gallery-frame";

export default {
  title: "Foundation (UI Core)/Retro palettes",
  description: "Compare color, spacing, borders, and radii on the same UI Core components.",
  fullscreen: true,
} satisfies CanvasMeta;

export const Windows98 = {
  name: "Windows 98",
  defaultTheme: "windows-98",
  render: (_, { theme }) => <ControlsGallery theme={theme} />,
} satisfies CanvasFrame;

export const EightBit = {
  name: "8-bit",
  defaultTheme: "8-bit",
  render: (_, { theme }) => <ControlsGallery theme={theme} />,
} satisfies CanvasFrame;
