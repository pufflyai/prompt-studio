import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { preparePackagedExtensionSource } from "../packaged/packaged-extension-source";
import { prepareMemoryExtensions } from "./desktop-memory-app";

/** Persistent first-party tool home: real installation, PGlite and preparation paths. */
export const prepareOpeningProfile = async (home: string, signal: AbortSignal) => {
  const profile = await prepareMemoryExtensions(join(home, "default-sources"), signal, false);
  const catalog = JSON.parse(
    readFileSync(resolve(import.meta.dirname, "../../../pstdio-api/files/extension-catalog.json"), "utf8"),
  ) as {
    extensions: { installName: string; origin: { path: string } }[];
  };
  const tools = ["planner", "notes", "artifacts", "canvas", "github", "performance"];
  const sources = [...profile.sources];
  for (const installName of tools) {
    const entry = catalog.extensions.find((entry) => entry.installName === installName);
    if (!entry) throw new Error(`Missing first-party opening profile tool: ${installName}`);
    const source = await preparePackagedExtensionSource(
      join(home, "tool-sources", installName),
      resolve(import.meta.dirname, "../../../..", entry.origin.path),
      { install: true, signal },
    );
    sources.push({ installName, source });
  }
  return sources;
};
