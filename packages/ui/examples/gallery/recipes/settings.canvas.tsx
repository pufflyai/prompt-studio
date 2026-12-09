import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { SettingsMenuExamples } from "./settings/settings-menu";

export default {
  title: "Design system/Recipes/Settings",
  description: "Grouped settings rows: label and description beside a switch, selection, action or custom control.",
} satisfies CanvasMeta;

export const Settings = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SettingsMenuExamples} />,
} satisfies CanvasFrame;
