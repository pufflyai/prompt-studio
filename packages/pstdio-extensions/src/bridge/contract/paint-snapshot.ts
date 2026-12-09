export interface WebviewPaintRect {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  background: string;
  fontSize: number;
  fontWeight: number;
}
export interface WebviewPaintSnapshot {
  generation: string;
  useful: boolean;
  width: number;
  height: number;
  fresh: boolean;
  rects: WebviewPaintRect[];
}
const escapeText = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 16384;
const color = (value: unknown) =>
  typeof value === "string" &&
  value.length <= 128 &&
  /^(?:rgba?\([\d.,% /]+\)|#[a-fA-F0-9]{3,8}|transparent)$/.test(value);

/** Constructed markup has no URL-bearing or active elements, even for an untrusted guest payload. */
export const renderPaintSnapshot = (input: unknown) => {
  if (!input || typeof input !== "object") return null;
  const snapshot = input as WebviewPaintSnapshot;
  if (
    !number(snapshot.width) ||
    !number(snapshot.height) ||
    snapshot.width <= 0 ||
    snapshot.height <= 0 ||
    !Array.isArray(snapshot.rects) ||
    snapshot.rects.length > 1000
  )
    return null;
  let length = 0;
  const markup: string[] = [];
  for (const rect of snapshot.rects) {
    if (!rect || ![rect.x, rect.y, rect.width, rect.height, rect.fontSize, rect.fontWeight].every(number)) return null;
    if (typeof rect.text !== "string" || !color(rect.color) || !color(rect.background)) return null;
    length += rect.text.length;
    if (length > 128 * 1024 || rect.width < 0 || rect.height < 0) return null;
    markup.push(
      `<div style="position:absolute;overflow:hidden;white-space:pre-wrap;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;font:${rect.fontWeight} ${rect.fontSize}px system-ui;color:${rect.color};background:${rect.background}">${escapeText(rect.text)}</div>`,
    );
  }
  if (!markup.length) return null;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><body style="margin:0;overflow:hidden">${markup.join("")}</body>`;
};
