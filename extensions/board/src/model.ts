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
const patch = z.union([
  schema.pick({ x: true, y: true }),
  schema.pick({ x: true, y: true, width: true, height: true }),
  schema.pick({ text: true }),
  schema.pick({ color: true }),
]);
export const changeSchema = z.union([
  z.strictObject({ id, patch }),
  z.strictObject({ id, shape: schema.nullable() }).refine((value) => !value.shape || value.shape.id === value.id),
]);
export type Change = z.infer<typeof changeSchema>;

export function applyChange(items: Map<string, Shape>, change: Change) {
  const { id } = change;
  if ("patch" in change) {
    const current = items.get(id);
    if (current) items.set(id, { ...current, ...change.patch });
  } else if (change.shape) items.set(id, change.shape);
  else items.delete(id);
}

export function fields(change: Change) {
  if ("patch" in change) {
    return Object.fromEntries(
      Object.entries(change.patch).map(([field, value]) => [`/${change.id}/${field}`, value] as const),
    );
  }
  return { [`/${change.id}`]: change.shape };
}

export function movement(item: Shape, action: Action): Change {
  const { id, x, y, width, height } = item;
  return { id, patch: action === "move" ? { x, y } : { x, y, width, height } };
}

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
    // The starter exists before the first write. Its untouched fields are implicit.
    const item = schema.safeParse(key === initial.id && raw && typeof raw === "object" ? { ...initial, ...raw } : raw);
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
