import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CanvasEntry } from "./manifest";

export const IDENTITY_CONFIG = ".canvas/ids.json";

export const canvasSource = (canvas: CanvasEntry) => canvas.source ?? canvas.id;

const isDirectoryPrefix = (value: unknown): value is string =>
  typeof value === "string" &&
  /^(?:[^/\\]+\/)+$/.test(value) &&
  value
    .slice(0, -1)
    .split("/")
    .every((part) => part !== "." && part !== ".." && !part.includes(":"));

/** Keep saved layouts and links when a project's Canvas sources move. */
export const preserveCanvasIdentities = async (root: string, canvases: CanvasEntry[]) => {
  const config = await readFile(join(root, IDENTITY_CONFIG), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (config === undefined) return canvases;
  const parsed: unknown = JSON.parse(config);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`${IDENTITY_CONFIG} must map source directory prefixes to previous directory prefixes`);

  const prefixes = Object.entries(parsed);
  for (const [source, previous] of prefixes)
    if (!isDirectoryPrefix(source) || !isDirectoryPrefix(previous))
      throw new Error(`Invalid Canvas directory mapping in ${IDENTITY_CONFIG}: ${source}`);
  prefixes.sort(([a], [b]) => b.length - a.length);

  const reserved = new Set(canvases.map((canvas) => canvas.id));
  return canvases.map((canvas) => {
    const mapping = prefixes.find(([source]) => canvas.id.startsWith(source));
    if (!mapping) return canvas;
    const [source, previous] = mapping;
    const id = previous + canvas.id.slice(source.length);
    if (id === canvas.id) return canvas;
    if (reserved.has(id)) throw new Error(`Duplicate Canvas identity in ${IDENTITY_CONFIG}: ${id}`);
    // Existing Canvas readers open parameter files relative to the identity.
    if (canvas.frames.some((frame) => frame.save))
      throw new Error(`Cannot retain the previous identity for ${canvas.id} with file-backed frame parameters`);
    reserved.add(id);
    return { ...canvas, id, source: canvas.id };
  });
};
