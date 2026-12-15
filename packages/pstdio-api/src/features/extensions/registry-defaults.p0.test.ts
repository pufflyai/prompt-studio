import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { stopExtensionPreparation } from "pstdio-extensions";
import { type EmbeddedRegistrySeed, packExtensionSource, starterExtensionIds } from "pstdio-extensions/distribution";
import { installDefaultExtensions, installRepoDefaultExtensions } from "./default-extensions";

test("registry bootstrap retains a distinct initial tool for every publisher", async () => {
  const root = await mkdtemp(join(tmpdir(), "registry-defaults-"));
  const packages = new Map<string, Awaited<ReturnType<typeof packExtensionSource>>>();
  for (const [publisher, name] of [
    ["pstdio", "notes"],
    ["alice", "notes"],
  ]) {
    const path = join(root, publisher!);
    await mkdir(path);
    await Bun.write(
      join(path, "package.json"),
      JSON.stringify({
        publisher,
        name,
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      }),
    );
    await Bun.write(join(path, "extension.ts"), "export default {};");
    packages.set(`${publisher}/${name}`, await packExtensionSource(path));
  }
  const registry = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      for (const [id, source] of packages) {
        if (path === `/api/${id}/versions`)
          return Response.json({ versions: [{ ...source.manifest, sha256: source.sha256, withdrawn: false }] });
        if (path === `/api/${id}/1.0.0/file`) return new Response(source.bytes);
      }
      return new Response(null, { status: 404 });
    },
  });
  try {
    const installed = await installDefaultExtensions({
      env: {
        ...process.env,
        PSTDIO_HOME: join(root, "home"),
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify(["pstdio.notes", "alice.notes"]),
      },
      releaseRef: `psx:${registry.url.origin}`,
    });
    expect(installed.map((source) => source.metadata.id).sort()).toEqual(["alice.notes", "pstdio.notes"]);
    expect(new Set(installed.map((source) => source.targetPath)).size).toBe(2);
  } finally {
    await stopExtensionPreparation();
    await registry.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("cold startup verifies all four embedded starter sources without PSX or Git", async () => {
  const root = await mkdtemp(join(tmpdir(), "starter-seed-"));
  const old = process.env.PSTDIO_EXTENSION_SEED_MANIFEST;
  const seed: EmbeddedRegistrySeed = { registry: "http://127.0.0.1:9", releases: {} };
  try {
    for (const id of starterExtensionIds) {
      const dir = join(root, id);
      const [publisher, name] = id.split(".");
      await Bun.write(
        join(dir, "package.json"),
        JSON.stringify({
          publisher,
          name,
          version: "1.0.0",
          main: "extension.ts",
          engines: { pstdio: `^${EXTENSION_API_VERSION}` },
          pstdio: { scope: id === "pstdio.home" ? "repo" : "user" },
        }),
      );
      await Bun.write(join(dir, "extension.ts"), "export default {};");
      const packed = await packExtensionSource(dir);
      const source = join(root, packed.filename);
      await Bun.write(source, packed.bytes);
      seed.releases[id] = { source, release: { ...packed.manifest, sha256: packed.sha256, withdrawn: false } };
    }
    const manifest = join(root, "seed.json");
    await Bun.write(manifest, JSON.stringify(seed));
    process.env.PSTDIO_EXTENSION_SEED_MANIFEST = manifest;
    const input = { env: { PSTDIO_HOME: join(root, "home") }, releaseRef: `psx:${seed.registry}` };
    const installed = await installDefaultExtensions(input);
    expect(installed.map(({ metadata }) => metadata.id).sort()).toEqual([
      "pstdio.onboarding",
      "pstdio.session-browser",
      "pstdio.skills",
    ]);
    expect(installed.every((entry) => entry.source.ref?.startsWith("psx:"))).toBe(true);
    const repo = await installRepoDefaultExtensions({
      ...input,
      repoPath: join(root, "repo"),
      defaultExtensions: starterExtensionIds,
    });
    expect(repo.materialized).toEqual(["home"]);
    await Bun.write(seed.releases["pstdio.home"]!.source, "corrupt");
    await expect(
      installRepoDefaultExtensions({ ...input, repoPath: join(root, "peer"), defaultExtensions: starterExtensionIds }),
    ).rejects.toThrow("SHA-256");
  } finally {
    await stopExtensionPreparation();
    if (old === undefined) delete process.env.PSTDIO_EXTENSION_SEED_MANIFEST;
    else process.env.PSTDIO_EXTENSION_SEED_MANIFEST = old;
    await rm(root, { recursive: true, force: true });
  }
});
