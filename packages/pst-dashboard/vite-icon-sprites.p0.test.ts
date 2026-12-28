import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build, normalizePath } from "vite";
import { createIconSprites } from "./vite-icon-sprites";

test("the built registry preserves inline icon identity and resolves other Lucide geometry locally", async () => {
  const ui = import.meta.resolve("@pstdio/ui");
  const entry = normalizePath(fileURLToPath(ui));
  const result = await build({
    root: import.meta.dirname,
    configFile: false,
    base: "/dashboard/",
    logLevel: "silent",
    plugins: [
      createIconSprites(),
      {
        name: "registry-test",
        enforce: "pre",
        load(id) {
          if (id === entry) return 'export {icons,Flag} from "lucide-react"';
        },
      },
    ],
    build: { write: false, rolldownOptions: { input: entry, preserveEntrySignatures: "strict" } },
  });
  if (!("output" in result)) throw new Error("Missing browser build");
  const original = createRequire(ui)("lucide-react") as typeof import("lucide-react");
  const assets = new Map<string, string>(
    result.output.flatMap((file) =>
      file.type === "asset" ? [[`/dashboard/${file.fileName}`, String(file.source)] as const] : [],
    ),
  );
  const chunk = result.output.find((file) => file.type === "chunk" && file.isEntry);
  if (!chunk || chunk.type !== "chunk") throw new Error("Missing icons");
  const directory = mkdtempSync(join(tmpdir(), "icon-sprites-"));
  try {
    const output = join(directory, "icons.mjs");
    writeFileSync(output, chunk.code);
    const built = (await import(pathToFileURL(output).href)) as typeof original;
    expect(built.icons.Flag).toBe(built.Flag);
    expect(Object.keys(built.icons).sort()).toEqual(Object.keys(original.icons).sort());
    let dynamic = 0;
    for (const [name, component] of Object.entries(built.icons)) {
      const originalIcon = original.icons[name as keyof typeof original.icons];
      const markup = renderToStaticMarkup(createElement(component));
      const match = markup.match(/<use href="([^"]+)#([A-Za-z0-9]+)"><\/use>/);
      if (!match) continue;
      dynamic++;
      const geometry = assets.get(match[1])?.split(`<g id="${name}">`)[1]?.split("</g>")[0];
      if (
        !geometry ||
        match[2] !== name ||
        markup.replace(match[0], geometry) !== renderToStaticMarkup(createElement(originalIcon))
      ) {
        throw new Error(`Invalid Lucide sprite for ${name}`);
      }
    }
    expect(dynamic).toBeGreaterThan(1200);
    const { AArrowUp } = built.icons;
    expect(AArrowUp).toBe(built.icons.AArrowUp);
    const label = renderToStaticMarkup(
      createElement(AArrowUp, { "aria-label": "Increase", size: 12, absoluteStrokeWidth: true }),
    );
    expect(label).toContain('aria-label="Increase"');
    expect(label).not.toContain("aria-hidden");
    expect(label).toContain('stroke-width="4"');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
