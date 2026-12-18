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

const palettes: Record<PaletteName, Record<ShapeKind, string>> = {
  studio: shapeColors,
  lagoon: pigments("#2768CE", "#8FE8D0", "#5852BC", "#07ADB1", "#57CCEA", "#FFC85C"),
  citrus: pigments("#EC493F", "#FFC632", "#D93072", "#FA8531", "#C5D840", "#FFB626"),
  orchid: pigments("#5844C5", "#FBA2CF", "#8B69E1", "#EB4A94", "#639DFC", "#FF805E"),
  forest: pigments("#16755D", "#E0D660", "#269883", "#8EB645", "#50C0AC", "#FEA343"),
  clay: pigments("#475F80", "#EFBF74", "#498A98", "#BF5046", "#DB8158", "#E9763C"),
};

// On midnight blue the same six shapes need brighter midtones and distinct hues.
const inkPalettes: typeof palettes = {
  studio: pigments("#40D9FF", "#FFE174", "#728BFF", "#FF578B", "#D980FF", "#FF8048"),
  lagoon: pigments("#519AFF", "#ABFFDB", "#9984FF", "#19E0BD", "#74EAFF", "#FFCC69"),
  citrus: pigments("#FF5B56", "#FFE261", "#FF6295", "#FF7141", "#CCF46D", "#FFBD47"),
  orchid: pigments("#9275FF", "#FFB9E0", "#CF91FF", "#FF579D", "#71C3FF", "#FF936B"),
  forest: pigments("#38C790", "#F8E570", "#68E7C3", "#B6E467", "#8FE8FC", "#FFAA57"),
  clay: pigments("#82A7DD", "#FFD081", "#70D1D8", "#FF7369", "#FFA384", "#FF893E"),
};

// Limit color drift and background glow so bright pigments stay distinct at high gradients.
export const inkStyles = {
  classic: { palettes, drift: 0.85, glow: 0.35 },
  vivid: { palettes: inkPalettes, drift: 0.64, glow: 0.14 },
};

export const pigmentColors = (recipe: { palette: PaletteName; inkStyle: keyof typeof inkStyles }) =>
  inkStyles[recipe.inkStyle].palettes[recipe.palette];
