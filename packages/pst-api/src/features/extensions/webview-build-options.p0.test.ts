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
