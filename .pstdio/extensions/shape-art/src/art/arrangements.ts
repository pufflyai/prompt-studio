import type { Placement } from "./layout";
import type { Random } from "./random";
import type { Recipe } from "./recipe";
import { type ShapeKind, shapeAspect, shapeBaseRotation } from "./shapes";

const turn = Math.PI * 2;
const shape = (kind: ShapeKind, x: number, y: number, span: number, tilt = 0): Placement => ({
  kind,
  x,
  y,
  size: span / shapeAspect[kind],
  rotation: shapeBaseRotation[kind] + tilt,
});

// Layer hills and reflections around a sun. Respect a restricted list of shapes.
export const horizon = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const choose = (kind: ShapeKind) => (kinds.includes(kind) ? kind : random.pick(kinds));
  const x = width * random.range(0.35, 0.65);
  const line = height * random.range(0.62, 0.74);
  const sunSize = Math.min(width * 0.5, height * 0.48) * scale;
  const sun = choose("automation");
  const result = [shape(sun, x, line - sunSize / shapeAspect[sun] / 2, sunSize)];
  for (let i = 1; i < count; i++) {
    const row = Math.floor((i - 1) / 3);
    const depth = 1 / (1 + row * 0.36);
    if (i % 3 === 0) {
      result.push(shape(choose("command"), x, line + height * (0.09 + 0.11 * row), sunSize * depth));
    } else {
      const left = i % 3 === 1;
      const side = left ? x : width - x;
      const peak = (left ? 0 : width) + (left ? 1 : -1) * side * random.range(0.12, 0.6);
      const span = Math.min(height * 1.17, side * 1.45) * scale * random.range(0.73, 1.1) * depth;
      const hill = choose("skill");
      result.push(
        shape(
          hill,
          peak,
          line + height * (0.12 + row * 0.1) - (span / shapeAspect[hill]) * 0.22,
          span,
          random.range(-0.2, 0.2),
        ),
      );
    }
  }
  return result;
};

export const orbit = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const short = Math.min(width, height);
  const start = random.range(0, turn);
  const span = Math.min(short * 0.26, (Math.PI * (width + height) * 0.29) / count);
  return Array.from({ length: count }, (_, i) => {
    const a = start + ((i - 1) * turn) / Math.max(1, count - 1);
    const ring = i === 0 ? 0 : random.range(0.31, 0.4);
    const diameter = i === 0 ? short * 0.38 : span * random.range(0.55, 1.1);
    return shape(
      random.pick(kinds),
      width * (0.5 + ring * Math.cos(a)),
      height * (0.5 + ring * Math.sin(a)),
      diameter * scale,
      a + Math.PI / 2,
    );
  });
};

export const wave = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const vertical = height > width;
  const length = Math.max(width, height);
  const breadth = Math.min(width, height);
  const phase = random.range(0, turn);
  const cycles = random.range(0.8, 1.6);
  const amplitude = breadth * 0.24;
  const kind = random.pick(kinds);
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    const angle = t * turn * cycles + phase;
    const across = breadth / 2 + amplitude * Math.sin(angle);
    const slope = Math.atan2(amplitude * Math.cos(angle) * turn * cycles, length);
    const span = Math.min((length / count) * 1.18, breadth * 0.5) * scale * (0.86 + 0.25 * Math.cos(angle));
    const mark = i % 3 === 1 ? random.pick(kinds) : kind;
    return vertical
      ? shape(mark, across, t * length, span, Math.PI / 2 - slope)
      : shape(mark, t * length, across, span, slope);
  });
};

export const quilt = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const cols = Math.min(count, Math.max(1, Math.round(Math.sqrt((count * width) / height))));
  const rows = Math.ceil(count / cols);
  const cell = Math.min(width / cols, height / rows);
  const pattern = Array.from({ length: 4 }, () => random.pick(kinds));
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const n = Math.min(cols, count - row * cols);
    const x = width / 2 + (col - (n - 1) / 2) * cell;
    const y = height / 2 + (row - (rows - 1) / 2) * cell;
    return shape(pattern[(row + col) % pattern.length], x, y, cell * 0.91 * scale, ((col - row) * Math.PI) / 2);
  });
};

// Repeat one motif around a hub. Long strokes point outwards like petals.
export const bloom = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const radius = Math.min(width, height) * scale;
  const start = random.range(0, turn);
  const petal = random.pick(kinds);
  const accent = random.pick(kinds);
  const petals = Array.from({ length: count - 1 }, (_, i) => {
    const a = start + (i * turn) / (count - 1);
    const kind = i % 2 && count % 2 ? accent : petal;
    return shape(
      kind,
      width / 2 + Math.cos(a) * radius * 0.28,
      height / 2 + Math.sin(a) * radius * 0.28,
      radius * (kind === "command" ? 0.42 : Math.min(0.37, 2.8 / count)),
      a,
    );
  });
  return [...petals, shape(random.pick(kinds), width / 2, height / 2, radius * 0.24, start)];
};

export const arch = (recipe: Recipe, random: Random) => {
  const { width, height, count, kinds, scale } = recipe;
  const size = Math.min((width * 1.45) / count, height * 0.42) * scale;
  const sequence = Array.from({ length: Math.ceil(count / 2) }, () => random.pick(kinds));
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    const a = Math.PI * (t - 0.5);
    const x = width * (0.5 + 0.41 * Math.sin(a));
    const y = height * (0.86 - 0.6 * Math.cos(a));
    return shape(
      sequence[Math.min(i, count - 1 - i)],
      x,
      y,
      size * (0.7 + 0.4 * Math.cos(a)),
      Math.atan2(0.6 * height * Math.sin(a), 0.41 * width * Math.cos(a)),
    );
  });
};
