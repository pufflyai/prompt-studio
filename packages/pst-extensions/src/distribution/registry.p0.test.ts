import { expect, test } from "bun:test";
import { packageMetadata } from "./package";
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
test("hosts below a short manifest’s declared range keep the previous compatible extension", () => {
  const manifest = packageMetadata({
    publisher: "pstdio",
    name: "notes",
    version: "2.0.0",
    main: "extension.ts",
    engines: { pst: "^0.6.8" },
  });
  const releases = [release("1.0.0", "^0.6.0"), release(manifest.version, manifest.enginesPstdio)];
  expect(chooseCompatibleRelease(releases, "0.6.7")?.version).toBe("1.0.0");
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
