import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { revisionDigest } from "pst-extensions/prepared-cache";
import { relocateRelease } from "./relocate-release";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const cache = join("cache", "extension-revisions");
const pointer = (path: string) => join(cache, "accepted", `${revisionDigest(path)}.json`);
const id = "13ed45c46b33284c";
const folder = join(cache, "revisions", id);
const entry = ".pstdio-release-runtime.mjs";
const view = "example.notes.view.notes";
const runtime = (path: string) => `export default ${JSON.stringify([pathToFileURL(path).href, path])};`;

async function fixture(warmed = true) {
  const root = mkdtempSync(join(tmpdir(), "relocate-"));
  roots.push(root);
  const old = join(root, "unavailable");
  const stage = join(root, "staging");
  const ready = join(root, "ready $&");
  const extension = join("extensions", "notes");
  const destination = join(ready, extension);
  const manifest = { id: "example.notes", version: "1.0.0", publisher: "example", name: "notes" };
  const ref = 'psx:{"registry":"https://example.test","id":"example.notes","version":"1.0.0"}';
  const source = {
    source_path: join(old, extension),
    source_ref: ref,
    source_hash: "a".repeat(64),
    extension_id: manifest.id,
    version: manifest.version,
  };
  const packagePath = join(old, folder, "package");
  const revision = {
    id,
    loadKey: id,
    prebuiltRelease: true,
    host: "previous-executable",
    manifest,
    sourceHash: source.source_hash,
    packagePath,
    entryPath: join(packagePath, entry),
    webviews: { [view]: { id: "b".repeat(64), distDir: join(old, folder, "webviews", "0") } },
    diagnostics: [],
  };
  const verifiedInstall = { sourcePath: source.source_path, ref };
  const accepted = { ...revision, verifiedInstall };
  const original = join(stage, pointer(source.source_path));
  const bundle = join(stage, folder);
  const sourceSha256 = "c".repeat(64);
  const metadata = { format: 1, extensionId: manifest.id, version: manifest.version, sourceSha256, webviews: [view] };
  await Bun.write(original, JSON.stringify(accepted));
  await Bun.write(join(bundle, "release-bundle.json"), JSON.stringify(metadata));
  if (warmed) await Bun.write(join(bundle, "warmed-release.json"), JSON.stringify({ sourceSha256, revision }));
  await Bun.write(join(bundle, "package", "package.json"), JSON.stringify(manifest));
  await Bun.write(join(bundle, "package", entry), runtime(packagePath));
  await Bun.write(join(bundle, "webviews", "0", "module.js"), "export default 1");
  const relocate = () => relocateRelease(stage, ready, source, destination);
  return { old, stage, ready, destination, accepted, original, bundle, relocate };
}

test.each(["warm", "cold"])("%s release runs without the old home", async (mode) => {
  const warmed = mode === "warm";
  const f = await fixture(warmed);
  await f.relocate();
  renameSync(f.stage, f.ready);
  const accepted = await Bun.file(join(f.ready, pointer(f.destination))).json();
  const packagePath = join(f.ready, folder, "package");
  expect(accepted.packagePath).toBe(packagePath);
  expect(accepted.entryPath).toBe(join(packagePath, entry));
  expect(accepted.webviews[view].distDir).toBe(join(f.ready, folder, "webviews", "0"));
  expect(accepted.verifiedInstall).toEqual({ ...f.accepted.verifiedInstall, sourcePath: f.destination });
  expect((await import(pathToFileURL(accepted.entryPath).href)).default).toEqual([
    pathToFileURL(packagePath).href,
    packagePath,
  ]);
  if (warmed) {
    const { revision } = await Bun.file(join(f.ready, folder, "warmed-release.json")).json();
    expect(revision.packagePath).toBe(packagePath);
    expect(revision.webviews).toEqual(accepted.webviews);
  }
  expect(existsSync(f.old)).toBe(false);
});

const invalid = ["hash", "entry", "id", "ref", "view", "manifest", "absent", "warm", "bundle", "source", "version"];
test.each(invalid)("relocation refuses a mismatched release (%s)", async (field) => {
  const f = await fixture(field === "warm");
  const revision = f.accepted;
  if (field === "ref") revision.verifiedInstall.ref = "other";
  if (field === "source") revision.verifiedInstall.sourcePath = f.old;
  if (field === "view") revision.webviews[view].distDir = f.old;
  if (field === "manifest") revision.manifest.id = "example.other";
  if (field === "version") revision.manifest.version = "2.0.0";
  if (field === "id") revision.id = "../other";
  if (field === "entry") revision.entryPath = join(f.old, entry);
  if (field === "hash") revision.sourceHash = "d".repeat(64);
  if (field === "absent") rmSync(join(f.bundle, "package", entry));
  if (field === "warm") await Bun.write(join(f.bundle, "warmed-release.json"), "{}");
  if (field === "bundle") await Bun.write(join(f.bundle, "release-bundle.json"), "{}");
  await Bun.write(f.original, JSON.stringify(revision));
  await rejects(f.relocate());
  expect(existsSync(join(f.stage, pointer(f.destination)))).toBe(false);
  expect(existsSync(f.old)).toBe(false);
});

test("a missing release receipt cannot silently leave the extension without its runtime", async () => {
  const f = await fixture();
  rmSync(f.original);
  await rejects(f.relocate(), /missing accepted release/i);
  expect(existsSync(join(f.stage, pointer(f.destination)))).toBe(false);
});
