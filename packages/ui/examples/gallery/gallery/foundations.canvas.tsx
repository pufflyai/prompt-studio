import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ControlsGallery, Gallery } from "../gallery-frame";
import { ControlStatesExamples } from "./foundations/control-states";
import { GlyphIconExamples } from "./foundations/glyph-icon";
import { SurfaceStatesExamples } from "./foundations/surface-states";
import { TokensExamples } from "./foundations/tokens";
import { VisualizationsExamples } from "./foundations/visualizations";

export default {
  title: "Design system/Gallery/Foundations",
  description: "Tokens, control and surface states, glyphs, visualizations, and every foundation control on one page.",
} satisfies CanvasMeta;

export const ComponentGallery = {
  fullscreen: true,
  render: () => <ControlsGallery />,
} satisfies CanvasFrame;

export const Tokens = {
  render: () => <Gallery title="Tokens" example={TokensExamples} />,
} satisfies CanvasFrame;

export const ControlStates = {
  render: () => <Gallery title="Control states" example={ControlStatesExamples} />,
} satisfies CanvasFrame;

export const SurfaceStates = {
  render: () => <Gallery title="Surface states" example={SurfaceStatesExamples} />,
} satisfies CanvasFrame;

export const Glyphs = {
  name: "Prompt Studio glyphs",
  fullscreen: true,
  render: () => <Gallery fullscreen example={GlyphIconExamples} />,
} satisfies CanvasFrame;

export const Visualizations = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={VisualizationsExamples} />,
} satisfies CanvasFrame;

export const FlatImportedPalette = {
  name: "Component gallery · imported palette",
  description: "The same gallery in a plain VS Code palette, to check how imported themes map to tokens.",
  fullscreen: true,
  defaultTheme: "vscode-flat-dark",
  render: () => <ControlsGallery />,
} satisfies CanvasFrame;

export const VisualizationsCustomPalette = {
  name: "Visualizations · custom palette",
  description: "A contributed theme can override chart tokens independently of UI accent colors.",
  fullscreen: true,
  defaultTheme: "charts-forest",
  render: () => <Gallery fullscreen example={VisualizationsExamples} />,
} satisfies CanvasFrame;
