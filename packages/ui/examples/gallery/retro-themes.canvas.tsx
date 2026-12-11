import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { RetroControls } from "./gallery/retro-controls";
import { Gallery } from "./gallery-frame";

export default {
  title: "Design system/Gallery/Retro themes",
  description:
    "The core controls in the Windows 98 and 8-bit themes from Prompt Studio Dev, side by side. Their `pstdio.uiCore` settings change radius, fonts, spacing, border width and bevels as well as colors.",
} satisfies CanvasMeta;

export const Windows98 = {
  name: "Windows 98",
  defaultTheme: "windows-98",
  render: () => <Gallery title="Windows 98" example={RetroControls} />,
} satisfies CanvasFrame;

export const EightBit = {
  name: "8-bit",
  defaultTheme: "8-bit",
  render: () => <Gallery title="8-bit" example={RetroControls} />,
} satisfies CanvasFrame;
