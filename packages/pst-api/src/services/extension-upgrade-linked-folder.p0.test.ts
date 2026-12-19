import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashExtensionSource } from "pstdio-extensions/authoring";
import {
  linkedFolderChanged,
  linkedFolderRef,
  parseLinkedFolderRef,
} from "../features/extensions/linked-folder-source";
import { linkedFolderUpgradeInput } from "./extension-upgrade-linked-folder";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});
const linkedFolder = async () => {
  const path = await mkdtemp(join(tmpdir(), "linked-extension-"));
  folders.push(path);
  await writeFile(join(path, "package.json"), JSON.stringify({ name: "notes", publisher: "alice", version: "1.0.0" }));
  await writeFile(join(path, "extension.ts"), "export default {};\n");
  return { path, hash: hashExtensionSource(path) };
};
const destination = async () => ({
  installedSourcePath: "/home/extensions/notes",
  upgradeFromVersion: "1.0.0",
  upgradeBase: { path: "/home/extensions/notes", ref: null },
});
const choices: string[] = [];
const service = { assertInstalledSourceChoice: async (id: string) => choices.push(id) };

test("offers a linked folder's edits as an update, but not its dependencies or an unsynced folder", async () => {
  const folder = await linkedFolder();
  expect(parseLinkedFolderRef(linkedFolderRef(folder))).toEqual(folder);
  expect(await linkedFolderChanged(folder)).toBe(false);

  await rm(join(folder.path, "node_modules"), { recursive: true, force: true });
  await Bun.write(join(folder.path, "node_modules", "dep", "index.js"), "module.exports = 1;\n");
  expect(await linkedFolderChanged(folder)).toBe(false);

  await writeFile(join(folder.path, "extension.ts"), "export default { edited: true };\n");
  expect(await linkedFolderChanged(folder)).toBe(true);
  expect(await linkedFolderChanged({ ...folder, path: join(folder.path, "not-synced-yet") })).toBe(false);
});

test("reinstalls a changed linked folder without merging into the previous copy", async () => {
  const folder = await linkedFolder();
  const source = { id: "source-1", install_name: "notes", source_ref: linkedFolderRef(folder) };
  await expect(linkedFolderUpgradeInput(source, service, destination)).rejects.toThrow("no changes");

  await writeFile(join(folder.path, "extension.ts"), "export default { edited: true };\n");
  const input = await linkedFolderUpgradeInput(source, service, destination);
  expect(input).toEqual({
    installedSourcePath: "/home/extensions/notes",
    upgradeFromVersion: "1.0.0",
    source: folder.path,
    linkFolder: true,
    installName: "notes",
    force: true,
    retainBackup: true,
  });
  expect(choices).toContain("source-1");
  expect(await linkedFolderUpgradeInput({ ...source, source_ref: "psx:{}" }, service, destination)).toBeUndefined();
});
