import { type ShapeKind, shapeColors } from "./shapes";

export const paletteNames = ["studio", "lagoon", "citrus", "orchid", "forest", "clay"] as const;
export type PaletteName = (typeof paletteNames)[number];

// Keep the page, command, editor, skill, hook and automation swatches in the same order.
const pigments = (page: string, command: string, editor: string, skill: string, hook: string, automation: string) => ({
  page,
  command,
  editor,
  skill,
  hook,
  automation,
});

export const palettes: Record<PaletteName, Record<ShapeKind, string>> = {
  studio: shapeColors,
  lagoon: pigments("#2768CE", "#8FE8D0", "#5852BC", "#07ADB1", "#57CCEA", "#FFC85C"),
  citrus: pigments("#EC493F", "#FFC632", "#D93072", "#FA8531", "#C5D840", "#FFB626"),
  orchid: pigments("#5844C5", "#FBA2CF", "#8B69E1", "#EB4A94", "#639DFC", "#FF805E"),
  forest: pigments("#16755D", "#E0D660", "#269883", "#8EB645", "#50C0AC", "#FEA343"),
  clay: pigments("#475F80", "#EFBF74", "#498A98", "#BF5046", "#DB8158", "#E9763C"),
};
