import type { KilnVector } from "./kiln-data";

export const kilnPositionAt = (
  object: { position: KilnVector; positionKeys: { frame: number; position: KilnVector }[] },
  frame: number,
) => {
  const keys = [{ frame: 1, position: object.position }, ...(object.positionKeys ?? [])];
  const next = keys.findIndex((key) => key.frame > frame);
  if (next < 0) return keys[keys.length - 1].position;
  if (next === 0) return keys[0].position;
  const before = keys[next - 1];
  const after = keys[next];
  const progress = (frame - before.frame) / (after.frame - before.frame);
  return before.position.map((value, axis) => value + (after.position[axis] - value) * progress) as KilnVector;
};
