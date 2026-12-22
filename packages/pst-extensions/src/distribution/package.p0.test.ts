import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../test-utils/expect-rejection";
import {
  packageMetadata,
  packageSha256,
  packExtension,
  packExtensionSource,
  readExtensionPackage,
  unpackExtension,
} from "./package";
import { createPackageArchive } from "./package-archive";

test("published extension packs retain validated publisher-qualified members", () => {
  const raw = {
    publisher: "alice",
    name: "writing",
    version: "1.0.0",
    main: "extension.ts",
    engines: { pstdio: "^0.6.0" },
    extensionPack: ["pstdio.notes", "bob.reports"],
  };
  expect(packageMetadata(raw).extensionPack).toEqual(raw.extensionPack);
  for (const members of [[], ["notes"], ["bob.reports", "bob.reports"], ["alice.writing"]])
    expect(() => packageMetadata({ ...raw, extensionPack: members })).toThrow();
});

test("identical extension contents retain the released digest across publishing hosts", async () => {
  const encoder = new TextEncoder();
  const bytes = await createPackageArchive({
    "extension.ts": encoder.encode("export default {};\n"),
    "package.json": encoder.encode(
      JSON.stringify({
        publisher: "alice",
        name: "notes",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: "^0.6.0" },
      }),
    ),
  });
  // The Linux reference digest must also be produced by native publishers.
  expect(packageSha256(bytes)).toBe("00f3968121b1c14956538a21167258756f7b67dab89eade4019d26220e8f66aa");
  expect((await readExtensionPackage(bytes)).manifest.id).toBe("alice.notes");
});

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const fixture = async (version = "0.45.1") => {
  const root = await mkdtemp(join(tmpdir(), "extension-package-"));
  roots.push(root);
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "notes",
      publisher: "alice",
      version,
      main: "extension.ts",
      engines: { pstdio: "^0.2.0" },
      files: ["extension.ts", "assets"],
    }),
  );
  await writeFile(join(root, "extension.ts"), "export default {};");
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "assets", "icon.svg"), "<svg/>");
  await writeFile(join(root, "private.env"), "SECRET");
  return root;
};

test.each([
  "0.46.0-nightly.20261028030226",
  "1.0.0-rc.1+build.42",
  "1.0.0+build.001",
])("packs and unpacks the exact semantic version %s", async (version) => {
  const packed = await packExtension(await fixture(version));
  expect(packed.filename).toBe(`alice.notes-${version}.tgz`);
  const target = await mkdtemp(join(tmpdir(), "unpacked-extension-version-"));
  roots.push(target);
  const manifest = await unpackExtension(packed.bytes, target, {
    id: "alice.notes",
    version,
    sha256: packed.sha256,
  });
  expect(manifest.version).toBe(version);
  expect(JSON.parse(await readFile(join(target, "package.json"), "utf8")).version).toBe(version);
});

test.each([
  "01.2.3",
  "1.2",
  "1.2.3-01",
  "1.2.3-nightly..1",
  "1.2.3-",
  "1.2.3+",
  "1.2.3+build..1",
  "1.2.3/path",
  "1.2.3\n",
])("refuses malformed package version %s", (version) => {
  expect(() =>
    packageMetadata({
      name: "notes",
      publisher: "alice",
      version,
      main: "extension.ts",
      engines: { pstdio: "^0.2.0" },
    }),
  ).toThrow("Invalid extension package");
});

test("packs the declared runtime files under the full identity and round trips them", async () => {
  const root = await fixture();
  const packed = await packExtension(root);
  expect(packed.filename).toBe("alice.notes-0.45.1.tgz");
  const contents = await readExtensionPackage(packed.bytes);
  expect(contents.manifest.id).toBe("alice.notes");
  expect([...contents.files.keys()].sort()).toEqual(["assets/icon.svg", "extension.ts", "package.json"]);
  const target = await mkdtemp(join(tmpdir(), "unpacked-extension-"));
  roots.push(target);
  await unpackExtension(packed.bytes, target, { id: "alice.notes", version: "0.45.1", sha256: packed.sha256 });
  expect(await readFile(join(target, "assets", "icon.svg"), "utf8")).toBe("<svg/>");
  expect((await packExtension(root)).sha256).toBe(packed.sha256);
});

test("requires declared SVG icons in the published files and preserves their bytes", async () => {
  const root = await fixture();
  const path = join(root, "package.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...manifest, icon: "./assets/icon.svg", files: ["extension.ts"] }));
  await expectRejection(packExtension(root)).toThrow("icon");
  await writeFile(path, JSON.stringify({ ...manifest, icon: "./assets/icon.svg" }));
  const packed = await packExtension(root);
  const contents = await readExtensionPackage(packed.bytes);
  expect(await contents.files.get("assets/icon.svg")?.text()).toBe("<svg/>");
});

test("refuses modified packages and mismatched identities before writing files", async () => {
  const packed = await packExtension(await fixture());
  const target = await mkdtemp(join(tmpdir(), "refused-extension-"));
  roots.push(target);
  await expectRejection(
    unpackExtension(packed.bytes, target, {
      id: "bob.notes",
      version: "0.45.1",
      sha256: packed.sha256,
    }),
  ).toThrow("identity");
  await expectRejection(
    unpackExtension(packed.bytes, target, {
      id: "alice.notes",
      version: "0.45.1",
      sha256: "0".repeat(64),
    }),
  ).toThrow("SHA-256");
});

test("unchanged extension contents keep their package hash across clock and filesystem timestamp changes", async () => {
  const root = await fixture();
  const first = await packExtension(root);
  await Bun.sleep(1100);
  await utimes(join(root, "extension.ts"), new Date(0), new Date(0));
  const second = await packExtension(root);
  expect(second.sha256).toBe(first.sha256);
  expect(second.bytes).toEqual(first.bytes);
});

test("refuses unsafe archive paths", async () => {
  const bytes = new Uint8Array(
    await new Bun.Archive(
      {
        "../outside.ts": "export default {};",
      },
      { compress: "gzip" },
    ).bytes(),
  );
  await expectRejection(readExtensionPackage(bytes)).toThrow();
});

test("uses a portable package filename for an accepted Windows device publisher", async () => {
  const root = await fixture();
  const path = join(root, "package.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...manifest, publisher: "con" }));
  const packed = await packExtension(root);
  expect(packed.manifest.id).toBe("con.notes");
  expect(packed.filename).toBe("_con.notes-0.45.1.tgz");
});

test("rejects an oversized declared SVG before publishing an archive", async () => {
  const root = await fixture();
  const path = join(root, "package.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...manifest, icon: "./assets/icon.svg" }));
  await writeFile(join(root, "assets/icon.svg"), " ".repeat(256 * 1024 + 1));
  await expectRejection(packExtension(root)).toThrow("256 KiB");
});

test("a historical first-party archive retains its authored release identity", async () => {
  const root = await fixture();
  const raw = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  await writeFile(join(root, "package.json"), JSON.stringify({ ...raw, publisher: "pstdio", name: "pstdio-notes" }));
  const packed = await packExtension(root);
  const target = await mkdtemp(join(tmpdir(), "historical-release-"));
  roots.push(target);
  expect(
    (
      await unpackExtension(packed.bytes, target, {
        id: "pstdio.pstdio-notes",
        version: raw.version,
        sha256: packed.sha256,
      })
    ).id,
  ).toBe("pstdio.pstdio-notes");
  await expectRejection(
    unpackExtension(packed.bytes, target, { id: "pstdio.notes", version: raw.version, sha256: packed.sha256 }),
  ).toThrow("identity does not match");
});

test("local source archives keep short manifests unchanged while release packages enforce the publication minimum", async () => {
  const root = await fixture();
  const path = join(root, "package.json");
  const raw = JSON.parse(await readFile(path, "utf8"));
  const source = JSON.stringify({ ...raw, engines: { pst: "^0.6.7" }, pst: { scope: "repo" } });
  await writeFile(path, source);
  await expectRejection(packExtension(root)).toThrow("0.6.8");
  const local = await packExtensionSource(root);
  expect(await (await readExtensionPackage(local.bytes)).files.get("package.json")!.text()).toBe(source);

  const publishable = source.replace("^0.6.7", "^0.6.8");
  await writeFile(path, publishable);
  const packed = await packExtension(root);
  expect(await (await readExtensionPackage(packed.bytes)).files.get("package.json")!.text()).toBe(publishable);
});

test("published pst manifests validate their API ranges and settings", () => {
  const raw = { publisher: "alice", name: "notes", version: "1.0.0", main: "extension.ts" };
  expect(packageMetadata({ ...raw, engines: { pst: "^0.6.8" } }).enginesPstdio).toBe("^0.6.8");
  for (const pst of [{ scope: "unknown" }, { processEnvironment: ["PST_API_TOKEN"] }])
    expect(() => packageMetadata({ ...raw, engines: { pst: "^0.6.8" }, pst })).toThrow("pst.");
  for (const pst of ["^0.6.6", "^0.6.8 || ^0.5.0"])
    expect(() => packageMetadata({ ...raw, engines: { pst } })).toThrow("0.6.8");
  expect(packageMetadata({ ...raw, engines: { pst: "other", pstdio: "^0.6.0" } }).enginesPstdio).toBe("^0.6.0");
});
