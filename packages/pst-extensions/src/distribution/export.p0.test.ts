import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { exportExtension, packExtension, packExtensionSource, readExtensionPackage } from "./package";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "extension-export-"));
  roots.push(root);
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "notes",
      publisher: "alice",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: "^0.2.0" },
      files: ["extension.ts", "assets"],
    }),
  );
  await writeFile(join(root, "extension.ts"), "export default {};");
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "assets/icon.svg"), "<svg/>");
  return root;
};

test("exports a real ZIP with declared runtime files and excludes dependencies and previous archives", async () => {
  const root = await fixture();
  for (const dir of ["node_modules", ".git"]) {
    await mkdir(join(root, dir));
    await writeFile(join(root, dir, "private"), "secret");
  }
  await writeFile(join(root, "old.zip"), "old export");
  await writeFile(join(root, "old.tgz"), "old package");
  await writeFile(join(root, "private.env"), "secret");
  const result = await exportExtension(root);
  expect(result.filename).toBe("alice.notes-1.0.0.zip");
  const files = unzipSync(result.bytes);
  expect(Object.keys(files).sort()).toEqual(["assets/icon.svg", "extension.ts", "package.json"]);
  expect(strFromU8(files["extension.ts"]!)).toBe("export default {};");
});

test("refuses an export with a missing entry point", async () => {
  const root = await fixture();
  await rm(join(root, "extension.ts"));
  let failure: unknown;
  try {
    await exportExtension(root);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(Error);
  expect((failure as Error).message).toContain("entry point");
});

test("refuses links outside the extension", async () => {
  const root = await fixture();
  await symlink("/etc/hosts", join(root, "assets/hosts"));
  let failure: unknown;
  try {
    await exportExtension(root);
  } catch (error) {
    failure = error;
  }
  expect((failure as Error).message).toContain("symlink");
});

test.each([packExtension, packExtensionSource])("publication preserves declared ZIP assets (%#)", async (pack) => {
  const root = await fixture();
  await writeFile(join(root, "assets/template.zip"), "runtime template");
  const contents = await readExtensionPackage((await pack(root)).bytes);
  expect(await contents.files.get("assets/template.zip")?.text()).toBe("runtime template");
});

test("export preserves runtime ZIP assets and omits its own previous output", async () => {
  const root = await fixture();
  const manifest = JSON.parse(await Bun.file(join(root, "package.json")).text());
  delete manifest.files;
  await writeFile(join(root, "package.json"), JSON.stringify(manifest));
  await writeFile(join(root, "assets/template.zip"), "runtime template");
  const first = await exportExtension(root);
  await writeFile(join(root, first.filename), first.bytes);
  const files = unzipSync((await exportExtension(root)).bytes);
  expect(strFromU8(files["assets/template.zip"]!)).toBe("runtime template");
  expect(files[first.filename]).toBeUndefined();
});
