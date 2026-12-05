import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { CalendarExample } from "../recipe-examples";

export default {
  title: "Recipes/Calendar",
  fullscreen: true,
} satisfies CanvasMeta;

export const Calendar = {
  name: "Week schedule",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme}>
      <CalendarExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const Month = {
  name: "Month planning",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme}>
      <CalendarExample view="month" />
    </Gallery>
  ),
} satisfies CanvasFrame;
