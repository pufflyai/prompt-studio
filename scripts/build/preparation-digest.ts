import { createHash } from "node:crypto";
import { join } from "node:path";

export const preparationEntries = (root: string) => {
  const api = join(root, "packages/pst-api/src/features/extensions");
  const runtime = join(root, "packages/pst-extensions/src/runtime/preparation-worker.ts");
  return {
    workers: [join(api, "extension-preparation-worker.ts"), runtime],
    compilers: [join(api, "source-preparation-tasks.ts"), runtime],
  };
};

// Bundle the source validators and compilers independently of the installer. This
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
