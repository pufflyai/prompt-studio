import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MarmaladeApp } from "./marmalade";
import { Studio } from "./studio";

export default {
  title: "Workbench/Marmalade",
  description: "Edit The Great Wave with contextual tool options, a layer inspector, and live text effects.",
  fullscreen: true,
} satisfies CanvasMeta;

export const Marmalade = {
  defaultTheme: "showcase.marmalade",
  render: (_, { theme }) => (
    <Studio name="Marmalade" theme={theme}>
      <MarmaladeApp />
    </Studio>
  ),
} satisfies CanvasFrame;
