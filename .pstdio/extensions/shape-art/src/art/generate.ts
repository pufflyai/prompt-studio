import { z } from "zod";
import { createRandom } from "./random";
import { backgroundPresets, originalLayouts, recipeSchema } from "./recipe";
import { shapeKinds } from "./shapes";

const generationSchema = recipeSchema.pick({ width: true, height: true }).extend({
  layout: recipeSchema.shape.layout.removeDefault().optional(),
  palette: recipeSchema.shape.palette.removeDefault().optional(),
  background: z.enum(["paper", "ink"]).default("paper"),
  seed: z.string().min(1).optional(),
});

/** Save the seed with the recipe so a random piece can be reproduced and edited later. */
export const generateRecipe = (input: unknown) => {
  const { background, layout, palette, width, height, seed = crypto.randomUUID() } = generationSchema.parse(input);
  const random = createRandom(seed);
  const kinds = shapeKinds.filter(() => random.next() < 0.7);
  // Consume the same draws as the original generator so a saved seed still reproduces its piece.
  const original = random.pick(originalLayouts);
  const originalKinds = kinds.length ? kinds : [random.pick(shapeKinds)];
  return recipeSchema.parse({
    palette,
    seed,
    width,
    height,
    ...backgroundPresets[background],
    layout: layout ?? original,
    kinds: layout ? [...shapeKinds] : originalKinds,
    count: layout === "horizon" ? 7 : random.int(8, 24),
    scale: layout ? random.range(0.85, 1.12) : random.range(0.8, 1.6),
    offsetX: random.range(-0.06, 0.06),
    offsetY: random.range(-0.08, 0.02),
    bleed: random.range(0.2, 0.7),
    layers: random.int(24, 48),
    texture: random.range(0.35, 0.8),
    gradient: random.range(0.3, 0.75),
    grain: random.range(0.2, 0.55),
  });
};
