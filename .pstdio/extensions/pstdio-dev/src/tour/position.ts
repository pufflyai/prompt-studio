import type { Rect } from "./anchor";

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function placement(rect: Rect | null, width: number, height: number) {
  const edge = 12;
  const gap = 18;
  const topLimit = innerHeight - height - edge;
  const leftLimit = innerWidth - width - edge;
  // Leave navigation and the status bar accessible while the reviewer reopens a view.
  if (!rect) return { left: Math.max(edge, (innerWidth - width) / 2), top: Math.max(edge, (innerHeight - height) / 2) };
  const { x, y, width: w, height: h } = rect;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const top = clamp(cy - height / 2, edge, topLimit);
  const left = clamp(cx - width / 2, edge, leftLimit);
  const arrowY = clamp(cy - top, 16, height - 16);
  const arrowX = clamp(cx - left, 16, width - 16);
  if (x + w + gap <= leftLimit) return { left: x + w + gap, top, arrow: { left: 0, top: arrowY, rotate: "-45deg" } };
  if (x - width - gap >= edge)
    return { left: x - width - gap, top, arrow: { left: width, top: arrowY, rotate: "135deg" } };
  const below = innerHeight - y - h;
  const above = y > below;
  const maxHeight = Math.max(0, Math.max(y, below) - edge - gap);
  const tipHeight = Math.min(height, maxHeight);
  return {
    left,
    top: above ? y - gap - tipHeight : y + h + gap,
    arrow: { left: arrowX, top: above ? tipHeight : 0, rotate: above ? "225deg" : "45deg" },
    maxHeight,
  };
}
