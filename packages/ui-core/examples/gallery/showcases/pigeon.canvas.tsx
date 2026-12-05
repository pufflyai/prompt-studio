import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { PigeonApp } from "./pigeon";
import { Studio } from "./studio";

export default { title: "Workbench/Pigeon", fullscreen: true } satisfies CanvasMeta;
export const Pigeon = {
  defaultTheme: "showcase.pigeon",
  render: (_, { theme }) => (
    <Studio name="Pigeon" theme={theme}>
      <PigeonApp />
    </Studio>
  ),
} satisfies CanvasFrame;
