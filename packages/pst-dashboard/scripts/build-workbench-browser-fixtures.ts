import { resolve } from "node:path";
import { build } from "vite";

const [fixture, destination] = process.argv.slice(2);
if (!destination || (fixture !== "canvas" && fixture !== "settings"))
  throw new Error("Usage: build-workbench-browser-fixtures.ts <canvas|settings> <output folder>");

const outDir = resolve(destination);
const root = resolve(import.meta.dir, "..");
process.chdir(root);
const canvasPage = resolve(import.meta.dir, "workbench-browser-fixtures.html");
const settings = resolve(root, "src/workbench/canvases/react/settings");
const input =
  fixture === "canvas"
    ? { canvas: canvasPage }
    : {
        host: resolve(settings, "settings-lifetime.fixture.tsx"),
        guest: resolve(settings, "settings-lifetime-guest.fixture.ts"),
      };

// Build the fixtures with the dashboard's Vite config, including React Compiler.
await build({
  root,
  base: "./",
  publicDir: false,
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: { input, output: { entryFileNames: "[name].js" } },
  },
});
