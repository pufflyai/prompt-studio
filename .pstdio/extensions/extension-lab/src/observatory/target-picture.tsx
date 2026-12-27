import { useEffect, useRef } from "react";
import { type PlannedTarget, photoCount } from "./data";
import { seededRandom } from "./dome/noise";

/** The gas and dust of each object as soft lights: x, y and radius from 0 to 1, then the colour. */
const lights: Record<string, [x: number, y: number, radius: number, colour: string][]> = {
  ngc7000: [
    [0.42, 0.35, 0.34, "190,60,70"],
    [0.58, 0.5, 0.26, "210,80,80"],
    [0.5, 0.74, 0.16, "170,50,70"],
  ],
  m45: [
    [0.4, 0.42, 0.24, "90,130,230"],
    [0.6, 0.52, 0.22, "80,120,220"],
    [0.52, 0.68, 0.16, "90,130,230"],
  ],
  m42: [
    [0.5, 0.52, 0.42, "170,60,110"],
    [0.42, 0.42, 0.26, "90,110,210"],
    [0.52, 0.5, 0.14, "255,225,215"],
  ],
  b33: [
    [0.5, 0.3, 0.6, "175,45,55"],
    [0.75, 0.3, 0.4, "200,70,65"],
  ],
};
const spirals: Record<string, { tilt: number; angle: number; colour: string }> = {
  m31: { tilt: 0.32, angle: -0.6, colour: "225,200,170" },
  m81: { tilt: 0.6, angle: 0.5, colour: "215,205,190" },
  m51: { tilt: 0.92, angle: 0, colour: "190,200,235" },
};

/** The same object always gets the same stars. */
const seeded = (text: string) =>
  seededRandom([...text].reduce((sum, letter) => Math.imul(sum ^ letter.charCodeAt(0), 16777619), 2166136261));
/** The bright stars that give the Pleiades their shape. */
const sisters = [
  [0.3, 0.45],
  [0.43, 0.36],
  [0.42, 0.55],
  [0.53, 0.47],
  [0.6, 0.33],
  [0.66, 0.42],
  [0.72, 0.56],
] as const;

const glow = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, colour: string, alpha: number) => {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
  fill.addColorStop(0, `rgba(${colour},${alpha})`);
  fill.addColorStop(1, `rgba(${colour},0)`);
  ctx.fillStyle = fill;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
};

const drawSpiral = (ctx: CanvasRenderingContext2D, size: number, id: string, random: () => number) => {
  const { tilt, angle, colour } = spirals[id]!;
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(angle);
  ctx.scale(1, tilt);
  glow(ctx, 0, 0, size * 0.44, colour, 0.35);
  for (let index = 0; index < 900; index += 1) {
    const along = random();
    const turn = along * 7 + (index % 2) * Math.PI;
    const radius = size * (0.04 + along * 0.4);
    const spread = (random() - 0.5) * size * 0.07;
    glow(ctx, Math.cos(turn) * radius + spread, Math.sin(turn) * radius + spread, size * 0.018, colour, 0.3);
  }
  glow(ctx, 0, 0, size * 0.14, "255,240,215", 0.95);
  ctx.restore();
};

const drawCluster = (ctx: CanvasRenderingContext2D, size: number, random: () => number) => {
  for (let index = 0; index < 700; index += 1) {
    const radius = size * 0.4 * random() ** 2;
    const turn = random() * Math.PI * 2;
    glow(ctx, size / 2 + Math.cos(turn) * radius, size / 2 + Math.sin(turn) * radius, size * 0.012, "255,225,180", 0.8);
  }
};

const drawObject = (ctx: CanvasRenderingContext2D, size: number, id: string) => {
  const random = seeded(id);
  ctx.fillStyle = "#070912";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";
  for (const [x, y, radius, colour] of lights[id] ?? []) glow(ctx, x * size, y * size, radius * size, colour, 0.75);
  if (spirals[id]) drawSpiral(ctx, size, id, random);
  if (id === "m13") drawCluster(ctx, size, random);
  for (let index = 0; index < 70; index += 1)
    glow(ctx, random() * size, random() * size, size * (0.004 + random() * 0.01), "235,240,255", 0.9);
  if (id === "m45")
    for (const [x, y] of sisters) {
      glow(ctx, size * x, size * y, size * 0.1, "120,160,255", 0.6);
      glow(ctx, size * x, size * y, size * 0.03, "235,242,255", 1);
    }
  ctx.globalCompositeOperation = "source-over";
  if (id !== "b33") return;
  ctx.fillStyle = "#0b070b";
  ctx.beginPath();
  ctx.moveTo(size * 0.3, size);
  ctx.bezierCurveTo(size * 0.42, size * 0.75, size * 0.4, size * 0.6, size * 0.44, size * 0.46);
  ctx.bezierCurveTo(size * 0.48, size * 0.3, size * 0.62, size * 0.32, size * 0.68, size * 0.48);
  ctx.bezierCurveTo(size * 0.7, size * 0.56, size * 0.6, size * 0.54, size * 0.56, size * 0.58);
  ctx.bezierCurveTo(size * 0.56, size * 0.75, size * 0.7, size * 0.8, size * 0.76, size);
  ctx.fill();
};

/** Averaging photos removes noise: with none there is only grain, and every photo makes the object clearer. */
const addNoise = (ctx: CanvasRenderingContext2D, size: number, target: PlannedTarget) => {
  const random = seeded(`${target.id}:${target.frames}`);
  const clarity = Math.sqrt(Math.min(1, target.frames / target.goal));
  const image = ctx.getImageData(0, 0, size, size);
  for (let index = 0; index < image.data.length; index += 4) {
    const grain = (random() - 0.35) * 110 * (1 - clarity);
    for (let channel = 0; channel < 3; channel += 1)
      image.data[index + channel] = image.data[index + channel]! * (0.12 + 0.88 * clarity) + grain;
  }
  ctx.putImageData(image, 0, 0);
};

/** The object alone, fading into the sky around it, for the telescope scene. */
export const paintSkyObject = (canvas: HTMLCanvasElement, id: string) => {
  const ctx = canvas.getContext("2d")!;
  const size = canvas.width;
  drawObject(ctx, size, id);
  const edge = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size / 2);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "#000");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);
};

/** What the photos taken so far add up to. */
export const TargetPicture = ({ target, size }: { target: PlannedTarget; size: number }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    drawObject(ctx, size, target.id);
    addNoise(ctx, size, target);
  }, [size, target]);
  return (
    <canvas
      ref={canvas}
      width={size}
      height={size}
      role="img"
      aria-label={`${target.name} after ${photoCount(target)}`}
      style={{ display: "block", width: "100%", aspectRatio: "1", borderRadius: "var(--chakra-radii-sm)" }}
    />
  );
};
