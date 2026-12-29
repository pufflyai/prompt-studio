import { z } from "zod";
export const kinds = ["Rectangle", "Ellipse", "Diamond", "Triangle", "Note", "Text", "Arrow", "Line"] as const;
export type Kind = (typeof kinds)[number];
export const colors = ["Paper", "Lemon", "Mint", "Sky", "Lilac", "Rose"] as const;
export const corners = ["nw", "ne", "se", "sw"] as const;
export type Action = "move" | (typeof corners)[number];
const id = z.union([z.literal("start"), z.uuid()]);
const coordinate = z.number().finite().min(-100000).max(100000);
const size = z.number().finite().min(48).max(3000);
const schema = z.strictObject({
  id,
  kind: z.enum(kinds),
  color: z.enum(colors),
  x: coordinate,
  y: coordinate,
  width: size,
  height: size,
  text: z.string().max(512),
});
export type Shape = z.infer<typeof schema>;
export const changeSchema = z
  .strictObject({ id, shape: schema.nullable() })
  .refine((value) => !value.shape || value.shape.id === value.id);
export type Change = z.infer<typeof changeSchema>;
export const initial: Shape = {
  id: "start",
  kind: "Rectangle",
  x: 92,
  y: 148,
  width: 208,
  height: 156,
  color: "Paper",
  text: "",
};
export function draw(kind: Kind, center: { x: number; y: number }) {
  const width = kind === "Note" ? 160 : 186;
  const height = ["Text", "Arrow", "Line"].includes(kind) ? 68 : 140;
  return {
    ...initial,
    id: crypto.randomUUID(),
    kind,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    color: kind === "Note" ? ("Lemon" as const) : ("Paper" as const),
  };
}
export function readShapes(value: unknown) {
  const entries = value && typeof value === "object" ? value : {};
  const shapes: Shape[] = Object.hasOwn(entries, initial.id) ? [] : [initial];
  for (const [key, raw] of Object.entries(entries)) {
    const item = schema.safeParse(raw);
    if (item.success && item.data.id === key) shapes.push(item.data);
  }
  return shapes;
}
export function position(item: Shape, dx: number, dy: number, zoom: number, action: Action) {
  const x = dx / zoom,
    y = dy / zoom;
  if (action === "move") return { ...item, x: item.x + x, y: item.y + y };
  const west = action.endsWith("w"),
    north = action.startsWith("n");
  const width = Math.min(3000, Math.max(48, item.width + (west ? -x : x)));
  const height = Math.min(3000, Math.max(48, item.height + (north ? -y : y)));
  return {
    ...item,
    width,
    height,
    x: item.x + (west ? item.width - width : 0),
    y: item.y + (north ? item.height - height : 0),
  };
}
