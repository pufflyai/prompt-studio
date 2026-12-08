import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Studio } from "./studio";
import { ZiplineApp } from "./zipline";

export default { title: "Workbench/Zipline", fullscreen: true } satisfies CanvasMeta;
export const Zipline = {
  defaultTheme: "showcase.zipline",
  render: (_, { theme }) => (
    <Studio name="Zipline" theme={theme}>
      <ZiplineApp />
    </Studio>
  ),
} satisfies CanvasFrame;
