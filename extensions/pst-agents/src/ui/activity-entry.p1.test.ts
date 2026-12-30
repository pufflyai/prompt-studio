import { expect, test } from "bun:test";
import { join } from "node:path";

// A cold production bundle and isolated import exceeded Bun's default 5 s on Intel macOS.
test("the standalone Activity webview can start before any editor has loaded", async () => {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, "activity-entry.tsx")],
    target: "browser",
    format: "esm",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const entry = build.outputs.find((output) => output.path.endsWith(".js"))!;
  // Isolate the bundle from globals installed by other UI tests. Only import the view, without mounting it.
  const loadView = `
    globalThis.Element = class {};
    globalThis.document = { createElement: () => ({}), addEventListener() {}, compatMode: "CSS1Compat" };
    const source = new Blob([await Bun.stdin.text()], { type: "text/javascript" });
    const view = await import(URL.createObjectURL(source));
    if (typeof view.default?.mount !== "function") throw new Error("Missing Activity view");
  `;
  const child = Bun.spawn([process.execPath, "-e", loadView], { stdin: entry, stderr: "pipe" });
  const error = await new Response(child.stderr).text();
  expect(await child.exited, error.slice(-1000)).toBe(0);
}, 15_000);
