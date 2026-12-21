import { expect, test } from "bun:test";
import { readPackageManifestMetadata } from "../runtime/package-manifest";
import { expectRejection } from "../test-utils/expect-rejection";
import { packageMetadata, packageSha256, readExtensionPackage } from "./package";
import { createPackageArchive } from "./package-archive";
import {
  chooseCompatibleRelease,
  createRegistryClient,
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
    expect((await readExtensionPackage(bytes)).manifest.enginesPstdio).toBe(pst);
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
  const json = await files.get("package.json")!.text();
  // 0.53.0 reads only the original engine field, even when unrelated pst settings exist.
  expect(JSON.parse(json).engines.pstdio).toBe(selected?.enginesPstdio);
  const parsed = readPackageManifestMetadata(".", { json, hasFile: (path) => files.has(path) });
  expect(parsed.manifest?.id).toBe("alice.notes");
  expect(parsed.manifest?.version).toBe(selected?.version);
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

test("downloads a verified runtime across an additive host API update only", async () => {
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
    for (const other of ["0.6.5", "0.7.0", "0.6.7:extra"]) {
      await expect(client.downloadBundle(source, bundle, undefined, host.replace("0.6.6", other))).rejects.toThrow(
        "host",
      );
    }
  } finally {
    await registry.stop(true);
  }
});
