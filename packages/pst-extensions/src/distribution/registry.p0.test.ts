import { expect, test } from "bun:test";
import { expectRejection } from "../test-utils/expect-rejection";
import { readManifest0530 } from "./manifest-0-53-0.fixture";
import { packageMetadata, packageSha256, readExtensionPackage } from "./package";
import { createPackageArchive } from "./package-archive";
import {
  chooseCompatibleRelease,
  createRegistryClient,
  ExtensionRegistryUnavailableError,
  parseRegistrySourceRef,
  registrySourceRef,
  selectReleaseBundle,
} from "./registry";

const release = (version: string, enginesPstdio: string, withdrawn = false) => ({
  id: "pstdio.notes",
  version,
  enginesPstdio,
  withdrawn,
  sha256: "a".repeat(64),
});
test("selects the newest supported release and skips withdrawn releases", () => {
  const releases = [
    release("0.45.1", "^0.2.0"),
    release("0.46.0", "^0.3.0"),
    release("0.45.2", "^0.2.2"),
    release("0.45.3", "^0.2.0", true),
  ];
  expect(chooseCompatibleRelease(releases, "0.2.4")?.version).toBe("0.45.2");
  expect(chooseCompatibleRelease(releases, "0.2.0")?.version).toBe("0.45.1");
  expect(chooseCompatibleRelease(releases, "0.1.0")).toBeNull();
});
test("Prompt Studio 0.53.0 selects an archive it can read", async () => {
  const raw = { publisher: "alice", name: "notes", main: "extension.ts", version: "2.0.0" };
  const archive = (manifest: typeof raw & { engines: Record<string, string> }) =>
    createPackageArchive({
      "package.json": new TextEncoder().encode(JSON.stringify(manifest)),
      "extension.ts": new TextEncoder().encode("export default {}"),
    });
  for (const pst of ["^0.6.7", "^0.7.0 || ^0.6.7"]) {
    const source = { ...raw, engines: { pst } };
    expect(() => packageMetadata(source)).toThrow("0.6.8");
    const bytes = await archive(source);
    const local = await readExtensionPackage(bytes);
    expect(local.manifest.enginesPstdio).toBe(pst);
    expect(await readManifest0530(local.files)).toBeNull();
    await expectRejection(readExtensionPackage(bytes, "publish")).toThrow("0.6.8");
  }

  const releases = [];
  for (const bytes of [
    await archive({ ...raw, version: "1.0.0", engines: { pstdio: "^0.6.0", pst: "unrelated" } }),
    await archive({ ...raw, engines: { pst: "^0.6.8" } }),
  ]) {
    const { manifest, files } = await readExtensionPackage(bytes, "publish");
    releases.push({ ...manifest, files, withdrawn: false, sha256: packageSha256(bytes) });
  }
  const selected = chooseCompatibleRelease(releases, "0.6.7");
  expect(selected?.version).toBe("1.0.0");
  const files = releases.find((item) => item.sha256 === selected?.sha256)!.files;
  expect(await readManifest0530(files)).toEqual({
    id: "alice.notes",
    version: selected?.version,
    enginesPstdio: selected?.enginesPstdio,
  });
  expect(chooseCompatibleRelease(releases, "0.6.8")?.version).toBe("2.0.0");
});

test("records a registry identity without losing its base path", () => {
  const source = { registry: "https://base.example/psx", id: "pstdio.notes", version: "0.45.2" };
  expect(parseRegistrySourceRef(registrySourceRef(source))).toEqual(source);
  expect(parseRegistrySourceRef("https://github.com/example/repo@commit#extensions/notes")).toBeNull();
});

test("nightly qualification includes compatible prereleases while ordinary installs select stable", () => {
  const versions = [
    release("1.0.0", "^0.2.0"),
    release("1.1.0-nightly.20261209", "^0.3.0"),
    release("1.1.0-nightly.20261210", "^0.3.0", true),
  ];
  expect(chooseCompatibleRelease(versions, "0.3.0")).toBeNull();
  expect(chooseCompatibleRelease(versions, "0.3.0", true)?.version).toBe("1.1.0-nightly.20261209");
});

test("reads a release with all native variants retained across several host toolchains", async () => {
  const source = release("1.0.0", "^0.6.6");
  const targets = ["darwin:arm64", "darwin:x64", "linux:arm64", "linux:x64", "win32:arm64", "win32:x64"];
  const bundles = ["b", "c", "d"].flatMap((revision) =>
    targets.map((target, index) => ({
      host: `4:0.6.6:1.4.4:${revision.repeat(40)}:${target}`,
      sha256: `${index}${revision.repeat(63)}`,
      sizeBytes: 120,
      sourceSha256: source.sha256,
    })),
  );
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json({ versions: [{ ...source, bundles }] }),
  });
  try {
    const selected = await createRegistryClient(registry.url.origin).latest(source.id, "0.6.6");
    expect(selected).toEqual({ ...source, bundles });
  } finally {
    await registry.stop(true);
  }
});

test("reads each release date and ignores a malformed one without blocking the release", async () => {
  const publishedAt = "2026-12-03T10:00:00.000Z";
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      Response.json({
        versions: [
          { ...release("1.0.0", "^0.6.6"), publishedAt },
          { ...release("1.1.0", "^0.6.6"), publishedAt: "last Tuesday" },
        ],
      }),
  });
  try {
    const releases = await createRegistryClient(registry.url.origin).versions("pstdio.notes");
    expect(releases.map((item) => [item.version, item.publishedAt])).toEqual([
      ["1.0.0", publishedAt],
      ["1.1.0", undefined],
    ]);
  } finally {
    await registry.stop(true);
  }
});

test("downloads a verified runtime only across explicitly supported API versions", async () => {
  const source = release("1.0.0", "^0.6.0");
  const bytes = new TextEncoder().encode("published runtime");
  const host = "4:0.6.6:1.4.4:revision:linux:x64";
  const bundle = {
    host,
    sourceSha256: source.sha256,
    sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.length,
  };
  const registry = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(bytes) });
  try {
    const client = createRegistryClient(registry.url.origin);
    const target = host.replace("0.6.6", "0.6.7");
    const wrongSource = { ...bundle, host: target, sourceSha256: "b".repeat(64) };
    const exact = { ...bundle, host: target };
    expect(selectReleaseBundle({ ...source, bundles: [wrongSource, bundle] }, target)).toBe(bundle);
    expect(selectReleaseBundle({ ...source, bundles: [bundle, exact] }, target)).toBe(exact);
    for (const other of [
      "3:0.6.7:1.4.4:revision:linux:x64",
      target.replace("1.4.4", "1.4.5"),
      target.replace("revision", "other"),
      target.replace("linux", "darwin"),
      target.replace("x64", "arm64"),
    ]) {
      expect(selectReleaseBundle({ ...source, bundles: [bundle] }, other)).toBeUndefined();
    }
    expect(await client.downloadBundle(source, bundle, undefined, target)).toEqual(bytes);
    const next = host.replace("0.6.6", "0.7.0");
    const dual = { ...source, enginesPstdio: "^0.6.6 || ^0.7.0", bundles: [bundle] };
    expect(selectReleaseBundle(dual, next)).toBe(bundle);
    const invalid = { ...bundle, host: host.replace("0.6.6", "0.6.99999999999999999999999") };
    expect(selectReleaseBundle({ ...dual, bundles: [invalid, bundle] }, next)).toBe(bundle);
    expect(await client.downloadBundle(dual, bundle, undefined, next)).toEqual(bytes);
    for (const enginesPstdio of ["^0.6.6", "^0.7.0", "^0.6.7 || ^0.7.0", "^0.6.6 || ^0.7.1"]) {
      const unsupported = { ...dual, enginesPstdio };
      expect(selectReleaseBundle(unsupported, next)).toBeUndefined();
      await expect(client.downloadBundle(unsupported, bundle, undefined, next)).rejects.toThrow("host");
    }
    for (const other of ["0.6.5", "0.7.0", "0.6.7:extra"]) {
      await expect(client.downloadBundle(source, bundle, undefined, host.replace("0.6.6", other))).rejects.toThrow(
        "host",
      );
    }
  } finally {
    await registry.stop(true);
  }
});

test("reports a connection lost during the versions response as unavailable", async () => {
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"versions":['));
          },
        }),
      ),
  });
  try {
    await expectRejection(createRegistryClient(registry.url.origin, 200).versions("pstdio.notes")).toBeInstanceOf(
      ExtensionRegistryUnavailableError,
    );
  } finally {
    await registry.stop(true);
  }
});
