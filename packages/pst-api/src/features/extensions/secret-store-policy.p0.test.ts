import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { secretFileReason } from "./secret-store-policy";

test("only the release bundle opts in to keychain probing by default, even with inherited desktop variables", async () => {
  const env = { PSTDIO_BUILD_DESKTOP_RELEASE: "1", PSTDIO_DESKTOP_SIDECAR: "1", PSTDIO_DESKTOP_RELEASE: "1" };
  expect(secretFileReason({ env })).toBe("unsigned_runtime");
  const root = await mkdtemp(join(tmpdir(), "secret-store-policy-"));
  try {
    for (const release of [false, true]) {
      const result = await Bun.build({
        entrypoints: [join(import.meta.dir, "secret-store-policy.ts")],
        outdir: join(root, String(release)),
        target: "bun",
        define: { PSTDIO_BUILD_DESKTOP_RELEASE: String(release) },
      });
      const bundle: typeof import("./secret-store-policy") = await import(result.outputs[0].path);
      expect(bundle.secretFileReason({ env })).toBe(release ? undefined : "unsigned_runtime");
      expect(bundle.secretFileReason({ env: { PSTDIO_SECRET_STORE: "file" } })).toBe("configured_file");
      expect(bundle.secretFileReason({ env: { PSTDIO_SECRET_STORE: "keychain" } })).toBeUndefined();
      expect(bundle.secretFileReason({ signedRuntime: false, env })).toBe("unsigned_runtime");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
