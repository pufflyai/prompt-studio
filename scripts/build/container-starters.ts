import { copyFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { bundledStarters } from "./bundled-starters";
import { bakedExtensionReleaseRef } from "./baked-extension-release";

const root = join(import.meta.dir, "../..");
const target = `bun-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
const seed = await bundledStarters(root, bakedExtensionReleaseRef(), target);
const output = join(root, "__test-tmp__/container-starters");
await mkdir(output, { recursive: true });
for (const entry of [...Object.values(seed.releases), ...Object.values(seed.records ?? {})]) {
  for (const kind of ["source", "runtime"] as const) {
    const path = entry[kind];
    if (!path) continue;
    const file = basename(path);
    await copyFile(path, join(output, file));
    entry[kind] = `/app/extension-seed/${file}`;
  }
}
await Bun.write(join(output, "manifest.json"), JSON.stringify(seed));
