import { createHash } from "node:crypto";

// Bundle both worker entry points independently of the CLI and dashboard. This
// includes transitive build plugins and generated webview code, even when their
// package versions stay the same. A failed bundle must fail the build.
export const preparationDigest = async (entrypoints: string[], root = process.cwd()) => {
  const bundle = await Bun.build({
    entrypoints,
    root,
    target: "bun",
    external: ["playwright-core", "chromium-bidi/*"],
  });
  const hash = createHash("sha256");
  for (const output of [...bundle.outputs].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(JSON.stringify([output.path, output.size]));
    hash.update(new Uint8Array(await output.arrayBuffer()));
  }
  return hash.digest("hex");
};
