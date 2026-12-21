import { expect, test } from "bun:test";
import { packageCatalogMetadata, type RegistryRelease } from "pst-extensions/distribution";
import { selectCatalogRelease } from "./extension-release-targets";
import { extensionStatus } from "./extension-status";

const manifest = {
  name: "notes",
  publisher: "alice",
  version: "1.1.0",
  engines: { pstdio: "^0.6.0" },
  main: "extension.ts",
};
const sha256 = "a".repeat(64);
const source = { manifest, version: manifest.version, sha256 };
const hosts = ["linux", "mac"];
const release: RegistryRelease = {
  ...packageCatalogMetadata(manifest),
  extensionPack: undefined,
  id: "alice.notes",
  version: source.version,
  sha256,
  enginesPstdio: "^0.6.0",
  withdrawn: false,
  preview: { schemaVersion: 1, sha256 },
  bundles: hosts.map((host) => ({ host, sourceSha256: sha256, sha256, sizeBytes: 123 })),
};

test("distinguishes unpublished versions, pending changesets and immutable source drift", () => {
  expect(extensionStatus(source, [], hosts).action).toBe("Publish");
  expect(extensionStatus(source, [release], hosts).action).toBe("Current");
  const changed = { ...source, sha256: "b".repeat(64) };
  expect(extensionStatus(changed, [release], hosts).action).toBe("Review");
  expect(extensionStatus(changed, [release], hosts, "1.1.1").action).toBe("Version");
  expect(extensionStatus(source, [], hosts, "1.1.1").action).toBe("Version");
});

test("never recommends publishing an older, withdrawn or unsupported version", () => {
  expect(extensionStatus({ ...source, version: "2.0.0+build.42" }, [], hosts).action).toBe("Review");
  expect(extensionStatus(source, [{ ...release, version: "1.2.0" }], hosts).action).toBe("Review");
  expect(extensionStatus(source, [{ ...release, withdrawn: true }], hosts).action).toBe("Review");
});

test("reports missing catalog data on an identical short-only 0.6.7 release", () => {
  const historical = { ...source, manifest: { ...manifest, engines: { pst: "^0.6.7" } } };
  const existing = { ...release, enginesPstdio: "^0.6.7", displayName: null };
  expect(extensionStatus(historical, [existing], hosts)).toMatchObject({
    action: "Repair",
    reason: "Check metadata",
  });
});

test("only repairs matching source and checks each runtime against its source", () => {
  const bundles = release.bundles?.map((b) => (b.host === "linux" ? { ...b, sourceSha256: "c".repeat(64) } : b));
  const incomplete = { ...release, preview: undefined, bundles, description: "old" };
  expect(extensionStatus(source, [incomplete], hosts)).toMatchObject({
    action: "Repair",
    reason: "Check preview, metadata, runtime for linux",
  });
  expect(extensionStatus(source, [{ ...incomplete, sha256: "b".repeat(64) }], hosts).action).toBe("Review");
});

test("stable catalog qualification requires every starter and every versioned or published tool", () => {
  const pending = { id: release.id, version: "0.0.0" };
  const select = (versions: RegistryRelease[]) => selectCatalogRelease(pending, versions, "0.6.8");
  expect(() => selectCatalogRelease({ ...pending, id: "pstdio.home" }, [], "0.6.8")).toThrow();
  expect(() => selectCatalogRelease(release, [], "0.6.8")).toThrow();
  expect(() => select([{ ...release, withdrawn: true }])).toThrow();
  expect(() => select([{ ...release, enginesPstdio: "^0.7.0" }])).toThrow();
  expect(select([release])).toEqual(release);
  expect(select([])).toBeNull();
});
