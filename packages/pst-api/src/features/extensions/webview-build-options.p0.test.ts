import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webviewBuildOptionsFor } from "./webview-build-options";

test("preview webviews can load shared code from a data URL without relative chunks", async () => {
  const root = mkdtempSync(join(tmpdir(), "preview-webview-"));
  try {
    writeFileSync(join(root, "shared.ts"), "export const message = () => 'shared';");
    const entrypoints = ["first", "second"].map((name) => {
      const file = join(root, `${name}.ts`);
      writeFileSync(file, 'import { message } from "./shared"; export default message();');
      return file;
    });
    const options = webviewBuildOptionsFor("https://preview.example");
    const build = await Bun.build({ ...options, entrypoints, naming: "[name].[ext]" });
    const entries = build.outputs.filter((output) => output.kind === "entry-point");
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      const url = `data:text/javascript;base64,${Buffer.from(await entry.text()).toString("base64")}`;
      expect((await import(url)).default).toBe("shared");
    }
    expect(webviewBuildOptionsFor().splitting).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("preview modules resolve imported images without a hierarchical module URL", async () => {
  const root = mkdtempSync(join(tmpdir(), "preview-image-"));
  try {
    const entry = join(root, "canvas.ts");
    const outdir = join(root, "dist");
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    writeFileSync(join(root, "wave.jpg"), bytes);
    writeFileSync(entry, 'import wave from "./wave.jpg"; export default new URL(wave, import.meta.url).href;');
    const build = Bun.spawnSync({
      cmd: [
        process.execPath,
        "--conditions=source",
        "-e",
        `import { buildExtensionWebviewBatch } from "./extension-webview-builder";
        const result = await buildExtensionWebviewBatch({
          entryPaths: [${JSON.stringify(entry)}], outdir: ${JSON.stringify(outdir)}, signal: new AbortController().signal
        });
        if (!result.success) throw new Error(result.details);`,
      ],
      cwd: import.meta.dir,
      env: { ...process.env, WORKSPACE_PREVIEW_ORIGIN: "https://preview.example" },
    });
    expect(build.stderr.toString()).toBe("");
    expect(build.exitCode).toBe(0);
    const script = await Bun.file(join(outdir, "canvas.js")).text();
    const module = await import(`data:text/javascript;base64,${Buffer.from(script).toString("base64")}`);
    expect(module.default).toBe(`data:image/jpeg;base64,${bytes.toString("base64")}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
