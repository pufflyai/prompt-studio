import type { MarmaladeLayer } from "./marmalade.types";

export const marmaladeLineHeight = 1.2;

export const marmaladeTextStyle = (layer: MarmaladeLayer) => ({
  fontFamily: layer.fontFamily ?? "sans-serif",
  fontWeight: layer.fontWeight ?? "400",
  fontSize: layer.fontSize ?? layer.height * 0.8,
  letterSpacing: 0,
});
/** Where a text layer is anchored: its box only decides what left, center and right mean. */
export const marmaladeTextAnchor = ({ align = "left", width }: MarmaladeLayer) =>
  ({
    left: { x: 0, anchor: "start" },
    center: { x: width / 2, anchor: "middle" },
    right: { x: width, anchor: "end" },
  })[align] as { x: number; anchor: "start" | "middle" | "end" };

let context: CanvasRenderingContext2D | null | undefined;
const measure = (text: string, { fontFamily, fontWeight, fontSize }: ReturnType<typeof marmaladeTextStyle>) => {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return text.length * fontSize * 0.6;
  context.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  return context.measureText(text).width;
};

/** What a layer covers on the artboard, relative to its position. Text covers its letters, not its stored box. */
export const marmaladeBounds = (layer: MarmaladeLayer) => {
  if (layer.kind !== "text") return { x: 0, y: 0, width: layer.width, height: layer.height };
  const style = marmaladeTextStyle(layer);
  const lines = (layer.text ?? "").split("\n");
  // Empty text keeps a sliver, so it can still be found and clicked.
  const width = Math.max(style.fontSize / 2, ...lines.map((line) => measure(line, style)));
  const { x, anchor } = marmaladeTextAnchor(layer);
  const shift = { start: 0, middle: width / 2, end: width }[anchor];
  return { x: x - shift, y: 0, width, height: lines.length * marmaladeLineHeight * style.fontSize };
};
