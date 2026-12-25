import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import { stopExtensionPreparation } from "pst-extensions";
import {
  type EmbeddedRegistrySeed,
  packExtensionReleaseBundle,
  packExtensionSource,
  starterExtensionIds,
} from "pst-extensions/distribution";
import { createRegistryExtensionSource } from "../../services/registry-extension-source";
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
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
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

test("cold startup verifies all four bundled starters even with a different offline private registry", async () => {
  const root = await mkdtemp(join(tmpdir(), "starter-seed-"));
  const old = process.env.PSTDIO_EXTENSION_SEED_MANIFEST;
  let publicCalls = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      publicCalls++;
      return new Response(null, { status: 503 });
    },
  });
  const seed: EmbeddedRegistrySeed = { registry: server.url.origin, releases: {} };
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
          engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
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
    const input = { env: { PSTDIO_HOME: join(root, "home") }, releaseRef: "psx:http://127.0.0.1:8" };
    const prefetched: string[] = [];
    const installed = await installDefaultExtensions({
      ...input,
      prefetchRepoDefault: ({ id }) => prefetched.push(id),
    });
    expect(prefetched).toEqual([]);
    expect(installed.map(({ metadata }) => metadata.id).sort()).toEqual([
      "pstdio.onboarding",
      "pstdio.session-browser",
      "pstdio.skills",
    ]);
    expect(installed.every((entry) => entry.source.ref?.includes(seed.registry))).toBe(true);
    const repo = await installRepoDefaultExtensions({
      ...input,
      repoPath: join(root, "repo"),
      defaultExtensions: starterExtensionIds,
    });
    expect(repo.materialized).toEqual(["home"]);
    const updates = createRegistryExtensionSource({ release: { source: "registry", ref: input.releaseRef } });
    const [starter] = installed;
    expect(
      await updates.canUpgrade({
        source_kind: "registry",
        source_ref: starter!.source.ref!,
        extension_id: starter!.metadata.id,
      }),
    ).toBe(false);
    expect(publicCalls).toBe(0);
    const home = seed.releases["pstdio.home"]!;
    const bundle = await packExtensionReleaseBundle(
      { extensionId: home.release.id, version: home.release.version, sourceSha256: home.release.sha256, webviews: [] },
      { "runtime.mjs": new TextEncoder().encode("throw new Error('must not execute during startup')") },
      legacyExtensionApi,
    );
    home.runtime = join(root, "home-runtime.tgz");
    await Bun.write(home.runtime, bundle.bytes);
    home.release.bundles = [bundle.descriptor];
    await Bun.write(manifest, JSON.stringify(seed));
    const next = await installDefaultExtensions({
      ...input,
      env: { PSTDIO_HOME: join(root, "fresh") },
      prefetchRepoDefault: ({ id }) => prefetched.push(id),
    });
    expect(prefetched).toEqual(["pstdio.home"]);
    expect(next.some(({ metadata }) => metadata.id === "pstdio.home")).toBe(false);
    expect(publicCalls).toBe(0);
    await Bun.write(seed.releases["pstdio.home"]!.source, "corrupt");
    await expect(
      installRepoDefaultExtensions({ ...input, repoPath: join(root, "peer"), defaultExtensions: starterExtensionIds }),
    ).rejects.toThrow("SHA-256");
  } finally {
    await stopExtensionPreparation();
    await server.stop(true);
    if (old === undefined) delete process.env.PSTDIO_EXTENSION_SEED_MANIFEST;
    else process.env.PSTDIO_EXTENSION_SEED_MANIFEST = old;
    await rm(root, { recursive: true, force: true });
  }
});
