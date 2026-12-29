import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createLegacyDb } from "pst-db-migration/tools";
import { hashExtensionSource } from "pst-extensions/authoring";
import { revisionDigest } from "pst-extensions/prepared-cache";
import { migrateBackup } from "../../database-backup";
import { createReleaseRelocator } from "./relocate-release";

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
  const editable = join(stage, folder, "editable-source");
  if (warmed) await Bun.write(join(editable, "package.json"), JSON.stringify(manifest));
  const source = {
    source_path: join(old, extension),
    source_ref: ref,
    source_hash: warmed ? hashExtensionSource(editable) : "a".repeat(64),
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
  const relocateRelease = createReleaseRelocator();
  const relocate = () => relocateRelease(stage, ready, source, destination);
  return { old, stage, ready, destination, accepted, original, bundle, relocate, source, editable, root };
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

test("a registry install can recover only its accepted editable source from the closed backup", async () => {
  const f = await fixture();
  const legacy = await createLegacyDb({ path: join(f.stage, "pstdio.db") });
  try {
    await legacy.pglite.query(
      "INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,source_hash,source_ref,version,created_at,updated_at) VALUES ('s','notes','example.notes','Notes','registry',$1,$2,$3,$4,now(),now())",
      [f.source.source_path, f.source.source_hash, f.source.source_ref, f.source.version],
    );
  } finally {
    await legacy.close();
  }
  const converted = await migrateBackup("upgrade", f.stage, join(f.root, "converted"));
  expect(hashExtensionSource(join(converted, "extensions", "notes"))).toBe(f.source.source_hash);
  expect(existsSync(join(f.stage, "extensions"))).toBe(false);
  expect(existsSync(f.old)).toBe(false);
  await Bun.write(join(f.editable, "changed.ts"), "changed");
  await rejects(migrateBackup("upgrade", f.stage, join(f.root, "damaged")), /differ from the installed revision/);
  expect(existsSync(join(f.root, "damaged", "ready"))).toBe(false);
});

test("two registry installs share one warmed revision through upgrade and rollback", async () => {
  const f = await fixture();
  const names = ["notes", "notes-second"];
  const legacy = await createLegacyDb({ path: join(f.stage, "pstdio.db") });
  try {
    for (const name of names) {
      const sourcePath = join(f.old, "extensions", name);
      await Bun.write(
        join(f.stage, pointer(sourcePath)),
        JSON.stringify({
          ...f.accepted,
          verifiedInstall: { ...f.accepted.verifiedInstall, sourcePath },
        }),
      );
      await legacy.pglite.query(
        "INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,source_hash,source_ref,version,created_at,updated_at) VALUES ($1,$1,'example.notes','Notes','registry',$2,$3,$4,$5,now(),now())",
        [name, sourcePath, f.source.source_hash, f.source.source_ref, f.source.version],
      );
    }
  } finally {
    await legacy.close();
  }
  let home = f.stage;
  for (const direction of ["upgrade", "rollback"] as const) {
    home = await migrateBackup(direction, home, join(f.root, direction));
    const { revision } = await Bun.file(join(home, folder, "warmed-release.json")).json();
    expect(revision.packagePath).toBe(join(home, folder, "package"));
    expect(await Bun.file(revision.entryPath).text()).toBe(runtime(revision.packagePath));
    for (const name of names) {
      const sourcePath = join(home, "extensions", name);
      expect(hashExtensionSource(sourcePath)).toBe(f.source.source_hash);
      expect(await Bun.file(join(home, pointer(sourcePath))).json()).toEqual({
        ...revision,
        verifiedInstall: { ...f.accepted.verifiedInstall, sourcePath },
      });
    }
  }
});

test("a second install cannot change the contents of a shared revision", async () => {
  const f = await fixture();
  const relocate = createReleaseRelocator();
  await relocate(f.stage, f.ready, f.source, f.destination);
  const source = { ...f.source, source_path: join(f.old, "extensions", "second") };
  const destination = join(f.ready, "extensions", "second");
  await Bun.write(
    join(f.stage, pointer(source.source_path)),
    JSON.stringify({
      ...f.accepted,
      loadKey: "different",
      verifiedInstall: { ...f.accepted.verifiedInstall, sourcePath: source.source_path },
    }),
  );
  await rejects(relocate(f.stage, f.ready, source, destination), /conflicting receipts/i);
  expect(existsSync(join(f.stage, pointer(destination)))).toBe(false);
});
