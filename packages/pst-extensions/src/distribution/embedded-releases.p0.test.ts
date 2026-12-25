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

test("an offline development install uses the matching source when API variants share an ID and version", async () => {
  const root = await mkdtemp(join(tmpdir(), "starter-variants-"));
  const globals = globalThis as typeof globalThis & { PSTDIO_BUILD_EXTENSION_SEED?: EmbeddedRegistrySeed };
  const previous = globals.PSTDIO_BUILD_EXTENSION_SEED;
  const flag = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  const registry = "http://127.0.0.1:1";
  const pack = async (version: string) => {
    const folder = join(root, version);
    await Bun.write(
      join(folder, "package.json"),
      JSON.stringify({
        name: "notes",
        publisher: "alice",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${version}` },
      }),
    );
    await Bun.write(join(folder, "extension.ts"), "export default {};");
    const packed = await packExtensionSource(folder);
    const source = join(root, `${version}.tgz`);
    await Bun.write(source, packed.bytes);
    return { release: { ...packed.manifest, sha256: packed.sha256, withdrawn: false }, source };
  };
  try {
    const legacy = await pack("0.6.8");
    const records = await pack("0.7.0");
    globals.PSTDIO_BUILD_EXTENSION_SEED = {
      registry,
      releases: { "alice.notes": legacy },
      records: { "alice.notes": records },
    };
    const client = createRegistryClient(registry);
    for (const [flag, entry] of [
      ["0", legacy],
      ["1", records],
    ] as const) {
      process.env.PSTDIO_EXPERIMENTAL_SQLITE = flag;
      const target = join(root, `installed-${flag}`);
      await client.prepare(entry.release, target);
      expect((await Bun.file(join(target, "package.json")).json()).engines.pstdio).toBe(entry.release.enginesPstdio);
    }
    await expect(client.downloadSource(legacy.release)).rejects.toThrow();
  } finally {
    if (previous) globals.PSTDIO_BUILD_EXTENSION_SEED = previous;
    else delete globals.PSTDIO_BUILD_EXTENSION_SEED;
    if (flag === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    else process.env.PSTDIO_EXPERIMENTAL_SQLITE = flag;
    await rm(root, { force: true, recursive: true });
  }
});
