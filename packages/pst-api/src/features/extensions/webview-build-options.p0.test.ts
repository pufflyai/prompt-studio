import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildExtensionWebview } from "./extension-webview-builder";

test("relative image and font imports resolve under a scoped preview path regardless of source names", async () => {
  const root = mkdtempSync(join(tmpdir(), "preview-webview-"));
  const outdir = join(root, "dist");
  try {
    const names = ["Rock & Roll.jpg", "Inter[opsz,wght].woff2", "café @2x.jpg", "wave, blue.jpg"];
    const imports = names.map((name, index) => {
      writeFileSync(join(root, name), name);
      return `import asset${index} from "./${name}";`;
    });
    const entryPath = join(root, "main.ts");
    writeFileSync(entryPath, `${imports.join("\n")}\nexport default [${names.map((_, i) => `asset${i}`).join(",")}];`);
    const build = await buildExtensionWebview({ entryPath, outdir, signal: new AbortController().signal });
    expect(build.success).toBe(true);
    const { default: files } = await import(pathToFileURL(join(outdir, "module.js")).href);
    const base = "https://preview.example/.pc/frames/scope/view/assets/";
    for (const [index, name] of names.entries()) {
      const url = new URL(files[index], `${base}module.js`);
      expect(url.href.startsWith(base)).toBe(true);
      const file = url.href.slice(base.length);
      expect(file).toMatch(/^[\w-]+\.(jpg|woff2)$/);
      expect(await Bun.file(join(outdir, file)).text()).toBe(name);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
