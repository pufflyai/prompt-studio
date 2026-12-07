import { defineConfig } from "rolldown";
import { dts } from "rolldown-plugin-dts";
import { entries, external } from "./build-entries";

export default defineConfig({
  input: ["src/index.ts", "examples/gallery/gallery-theme.ts", ...entries.map((name) => `src/${name}`)],
  external: external.map((name) => new RegExp(`^${name}(?:/|$)`)),
  plugins: [dts({ emitDtsOnly: true, eager: true })],
  output: { dir: "dist", format: "es" },
});
