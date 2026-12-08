import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { BoomboxApp } from "./boombox";
import { Studio } from "./studio";

export default { title: "Workbench/Boombox", fullscreen: true } satisfies CanvasMeta;
export const Boombox = {
  defaultTheme: "showcase.boombox",
  render: (_, { theme }) => (
    <Studio name="Boombox" theme={theme}>
      <BoomboxApp />
    </Studio>
  ),
} satisfies CanvasFrame;
