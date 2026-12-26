import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ADR 0178. A blob module has no base for new URL(importedImage, import.meta.url).
// Only substitute files emitted by this build. Never resolve a path supplied by a view.
export const inlinePreviewImages = (outdir: string) => {
  const files = readdirSync(outdir);
  const images = new Map<string, string>();
  for (const file of files) {
    if (!/^preview-[\w-]+\.(?:png|jpe?g|gif|webp|avif|svg|ico)$/i.test(file)) continue;
    const path = join(outdir, file);
    images.set(
      JSON.stringify(`./${file}`),
      JSON.stringify(`data:${Bun.file(path).type};base64,${readFileSync(path, "base64")}`),
    );
  }
  if (!images.size) return;
  for (const file of files) {
    if (!file.endsWith(".js")) continue;
    const path = join(outdir, file);
    const script = readFileSync(path, "utf8");
    const updated = script.replace(/"\.\/preview-[\w-]+\.\w+"/g, (url) => images.get(url) ?? url);
    if (updated !== script) writeFileSync(path, updated);
  }
};
