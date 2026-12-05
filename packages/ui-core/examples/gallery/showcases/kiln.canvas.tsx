import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { KilnApp } from "./kiln";
import { Studio } from "./studio";

export default { title: "Workbench/Kiln", fullscreen: true } satisfies CanvasMeta;
export const Kiln = {
  defaultTheme: "showcase.kiln",
  render: (_, { theme }) => (
    <Studio name="Kiln" theme={theme}>
      <KilnApp />
    </Studio>
  ),
} satisfies CanvasFrame;
