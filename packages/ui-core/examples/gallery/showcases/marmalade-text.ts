import type { CSSProperties } from "react";

export const textFonts = [
  { value: "sans-serif", label: "Sans serif" },
  { value: "serif", label: "Serif" },
  { value: "monospace", label: "Monospace" },
] as const;
export const textWeights = [
  { value: "400", label: "Regular" },
  { value: "600", label: "Semibold" },
  { value: "700", label: "Bold" },
] as const;
export const textAlignments = [
  { value: "start", label: "Start" },
  { value: "center", label: "Center" },
  { value: "end", label: "End" },
] as const;

export interface TextEffects {
  glow: { enabled: boolean; color: string; size: number; opacity: number };
  outline: { enabled: boolean; color: string; width: number };
}

export const defaultEffects: TextEffects = {
  glow: { enabled: false, color: "#72d3df", size: 12, opacity: 75 },
  outline: { enabled: false, color: "#10263b", width: 2 },
};

interface TextStyle {
  fill: string;
  fontSize?: number;
  fontFamily?: (typeof textFonts)[number]["value"];
  fontWeight?: (typeof textWeights)[number]["value"];
  textAlign?: (typeof textAlignments)[number]["value"];
  effects?: TextEffects;
}

export type Typography = Omit<TextStyle, "fill">;

export const textAppearance = ({
  fill,
  fontSize = 36,
  fontFamily = "sans-serif",
  fontWeight = "400",
  textAlign = "start",
  effects,
}: TextStyle): CSSProperties => ({
  color: fill,
  fontSize,
  fontFamily,
  fontWeight,
  textAlign,
  ...(effects?.glow.enabled && {
    textShadow: `0 0 ${effects.glow.size}px color-mix(in srgb, ${effects.glow.color} ${effects.glow.opacity}%, transparent)`,
  }),
  ...(effects?.outline.enabled && {
    WebkitTextStroke: `${effects.outline.width}px ${effects.outline.color}`,
    paintOrder: "stroke fill",
  }),
});
