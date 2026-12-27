import { isAbsolute, resolve } from "node:path";
import { defineConfig } from "rolldown";
import { dts } from "rolldown-plugin-dts";

const entries = [
  "api",
  "client",
  "extensions",
  "extensions/react",
  "extensions/components",
  "extensions/keyboard",
  "hooks",
  "prompts",
  "resources",
  "testing",
  "testing/bun",
  "data",
];

const tsconfig = resolve(import.meta.dirname, "tsconfig.build.json");

// Bundles one self-contained .d.ts per entry. `pst-api-contracts` is private and `@/` is a source alias
// that tsc can write into inferred types, so both must be inlined rather than left as imports.
export default defineConfig({
  input: Object.fromEntries(
    entries.map((entry) => [entry.replaceAll("/", "-"), resolve(import.meta.dirname, `src/${entry}/index.ts`)]),
  ),
  tsconfig,
  external: (id) =>
    !id.startsWith(".") &&
    !isAbsolute(id) &&
    !id.startsWith("@/") &&
    !id.startsWith("pst-api-contracts") &&
    !id.startsWith("pstdio-records") &&
    !id.startsWith("pst-sync-contracts"),
  // Type files have no runtime, so imports kept only for side effects (such as CSS) must not survive.
  treeshake: { moduleSideEffects: "no-external" },
  plugins: [dts({ emitDtsOnly: true, tsconfig })],
  output: { dir: "dist", format: "es" },
});
