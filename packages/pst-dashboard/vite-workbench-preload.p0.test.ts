import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, normalizePath } from "vite";
import { createWorkbenchChunks } from "./vite-workbench-chunks";
import { createWorkbenchPreload } from "./vite-workbench-preload";

test("the dashboard preloads the workbench graph once and leaves optional features lazy", async () => {
  const root = mkdtempSync(join(tmpdir(), "workbench-preload-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(
      join(root, "index.html"),
      '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/src/startup.ts"></script></body></html>',
    );
    writeFileSync(join(root, "canvas.html"), '<script type="module" src="/src/canvas.ts"></script>');
    writeFileSync(join(root, "src/canvas.ts"), 'console.log("canvas");');
    writeFileSync(
      join(root, "src/startup.ts"),
      'import "./shared"; void import("./main"); window.extra = () => import("./feature");',
    );
    writeFileSync(join(root, "src/shared.ts"), 'console.log("shared");');
    writeFileSync(join(root, "src/main.tsx"), 'import "./shared"; import "./common"; console.log("workbench");');
    writeFileSync(join(root, "src/common.ts"), 'console.log("common");');
    writeFileSync(join(root, "src/feature.ts"), 'import "./common"; console.log("optional feature");');
    const result = await build({
      root,
      configFile: false,
      base: "/nested/",
      logLevel: "silent",
      plugins: [createWorkbenchChunks(), createWorkbenchPreload()],
      build: {
        write: false,
        rolldownOptions: {
          input: [join(root, "index.html"), join(root, "canvas.html")],
          output: { chunkFileNames: "[name].js" },
        },
      },
    });
    if (!("output" in result)) throw new Error("Missing browser build");
    const canvas = result.output.find((file) => file.fileName === "canvas.html");
    if (canvas?.type !== "asset") throw new Error("Missing canvas");
    expect(String(canvas.source)).not.toContain("/nested/main.js");
    const page = result.output.find((file) => file.fileName === "index.html");
    if (page?.type !== "asset") throw new Error("Missing index");
    const html = String(page.source);
    const preloads = [...html.matchAll(/<link [^>]*rel="modulepreload"[^>]+href="([^"]+)"/g)].map((match) => match[1]);
    expect(preloads).toContain("/nested/main.js");
    expect(preloads).toContain("/nested/workbench.js");
    const initial = result.output.filter((file) => file.type === "chunk" && file.fileName !== "feature.js");
    for (const file of initial) {
      if (file.type === "chunk") expect(file.code).not.toContain("optional feature");
    }
    expect(new Set(preloads).size).toBe(preloads.length);
    expect(preloads).not.toContain("/nested/feature.js");
    expect(preloads).not.toContain(html.match(/<script [^>]*src="([^"]+)"/)?.[1]);
    expect(html.indexOf("charset=")).toBeLessThan(html.indexOf("modulepreload"));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("the dashboard build rejects a circular static dependency introduced by grouping workbench modules", async () => {
  // Match Vite's resolved module IDs even when the temporary directory is a symlink.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "workbench-cycle-")));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "index.html"), '<script type="module" src="/src/startup.ts"></script>');
    writeFileSync(join(root, "src/startup.ts"), 'void import("./main");');
    writeFileSync(join(root, "src/main.tsx"), 'import { Editor } from "./editor"; console.log(new Editor());');
    writeFileSync(join(root, "src/editor.ts"), 'import { Field } from "./field"; export class Editor extends Field {}');
    writeFileSync(join(root, "src/field.ts"), 'import { Base } from "./base"; export class Field extends Base {}');
    writeFileSync(join(root, "src/base.ts"), "export class Base {}");
    // This source graph is acyclic. Grouping both ends creates two chunks
    // whose class definitions need each other before either can initialize.
    const group = new Set([join(root, "src/editor.ts"), join(root, "src/base.ts")].map(normalizePath));
    const field = normalizePath(join(root, "src/field.ts"));
    const result = build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [createWorkbenchPreload()],
      build: {
        write: false,
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: "workbench", test: (id) => group.has(id), includeDependenciesRecursively: false },
                { name: "field", test: (id) => id === field, includeDependenciesRecursively: false },
              ],
            },
          },
        },
      },
    });
    await expect(result).rejects.toThrow("Circular static workbench dependency");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("the startup chunk limit counts emitted UTF-8 bytes and ignores deferred views", async () => {
  const root = mkdtempSync(join(tmpdir(), "workbench-limit-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "index.html"), '<script type="module" src="/src/startup.ts"></script>');
    writeFileSync(join(root, "src/startup.ts"), 'void import("./main");');
    const large = `console.log("${"界".repeat(340_000)}");`;
    writeFileSync(join(root, "src/optional.ts"), large);
    writeFileSync(join(root, "src/main.tsx"), 'window.extra = () => import("./optional");');
    const bundle = () =>
      build({
        root,
        configFile: false,
        logLevel: "silent",
        plugins: [createWorkbenchPreload()],
        build: { write: false, target: "esnext" },
      });
    const output = await bundle();
    if (!("output" in output)) throw new Error("Missing browser build");
    expect(output.output.some((item) => item.type === "chunk" && Buffer.byteLength(item.code) > 1_000_000)).toBe(true);
    writeFileSync(join(root, "src/main.tsx"), large);
    await expect(bundle()).rejects.toThrow("Startup script exceeds 1000000 bytes");
    writeFileSync(join(root, "src/main.tsx"), 'console.log("small");');
    writeFileSync(join(root, "src/startup.ts"), `${large}void import("./main");`);
    await expect(bundle()).rejects.toThrow("Startup script exceeds 1000000 bytes");
    writeFileSync(join(root, "src/startup.ts"), 'console.log("broken entry");');
    await expect(bundle()).rejects.toThrow("Missing dashboard workbench import");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
