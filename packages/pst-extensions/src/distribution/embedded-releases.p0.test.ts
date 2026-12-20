import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EmbeddedRegistrySeed } from "./embedded-releases";
import { packExtensionSource } from "./package";
import { createRegistryClient, type RegistryRelease } from "./registry";

test("bundled published packages install offline through normal integrity checks and stay registry-bound", async () => {
  const root = await mkdtemp(join(tmpdir(), "bundled-registry-"));
  const globals = globalThis as typeof globalThis & { PSTDIO_BUILD_EXTENSION_SEED?: EmbeddedRegistrySeed };
  const previous = globals.PSTDIO_BUILD_EXTENSION_SEED;
  try {
    await Bun.write(
      join(root, "package.json"),
      JSON.stringify({
        publisher: "alice",
        name: "home",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: "^0.6.0" },
      }),
    );
    await Bun.write(join(root, "extension.ts"), "export default {};");
    const packed = await packExtensionSource(root);
    const release: RegistryRelease = {
      id: "alice.home",
      version: "1.0.0",
      enginesPstdio: "^0.6.0",
      sha256: packed.sha256,
      withdrawn: false,
    };
    const path = join(root, "source.tgz");
    await Bun.write(path, packed.bytes);
    globals.PSTDIO_BUILD_EXTENSION_SEED = {
      registry: "http://127.0.0.1:1",
      releases: { "alice.home": { release, source: path } },
    };
    await createRegistryClient("http://127.0.0.1:1").prepare(release, join(root, "installed"));
    expect((await Bun.file(join(root, "installed/package.json")).json()).publisher).toBe("alice");
    await Bun.write(path, "tampered");
    await expect(createRegistryClient("http://127.0.0.1:1").prepare(release, join(root, "tampered"))).rejects.toThrow();
    await expect(createRegistryClient("http://127.0.0.1:2").prepare(release, join(root, "other"))).rejects.toThrow(
      "unreachable",
    );
  } finally {
    if (previous) globals.PSTDIO_BUILD_EXTENSION_SEED = previous;
    else delete globals.PSTDIO_BUILD_EXTENSION_SEED;
    await rm(root, { recursive: true, force: true });
  }
});
