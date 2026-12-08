import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ScribbleApp } from "./scribble";
import { Studio } from "./studio";

export default { title: "Workbench/Scribble", fullscreen: true } satisfies CanvasMeta;
export const Scribble = {
  defaultTheme: "showcase.scribble",
  render: (_, { theme }) => (
    <Studio name="Scribble" theme={theme}>
      <ScribbleApp />
    </Studio>
  ),
} satisfies CanvasFrame;
