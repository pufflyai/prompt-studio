import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assetBytePaths } from "../storage/asset-byte-paths";
import { createFilesStorageService } from "./files";
import { importTextFileAsset } from "./import-file-asset";

const owner = { workbenchId: "p", extensionId: "test.skills" };
test("retry replaces its partial upload and leaves the original and user transfers intact", async () => {
  const root = await mkdtemp(join(tmpdir(), "storage-upgrade-"));
  try {
    const files = createFilesStorageService(root);
    const bytes = Buffer.from("Review");
    const storagePath = files.writeFile("p", "one", bytes);
    const op = createHash("sha256").update("one").digest("hex");
    const partial = assetBytePaths(root, {
      ...owner,
      extensionId: JSON.stringify(["import-text", owner.extensionId]),
    }).transfer(op);
    const user = assetBytePaths(root, owner).transfer(op);
    for (const file of [partial, user]) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, "partial");
    }
    const input = { id: "one", storagePath, hash: null, byteLength: bytes.length, mediaType: "text/plain" };
    const asset = await importTextFileAsset(root, owner, input);
    expect(asset.sha256).toBe(files.computeHash(bytes));
    expect(await readFile(assetBytePaths(root, owner).version(asset.sha256))).toEqual(bytes);
    expect(await readFile(storagePath)).toEqual(bytes);
    expect(await readFile(user, "utf8")).toBe("partial");
    expect(await Bun.file(partial).exists()).toBe(false);
    await writeFile(storagePath, Buffer.from([255]));
    await expect(importTextFileAsset(root, owner, { ...input, byteLength: 1 })).rejects.toThrow();
    expect(await Bun.file(partial).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("the upgrade refuses source substitution or redirects into another asset tree", async () => {
  const root = await mkdtemp(join(tmpdir(), "storage-upgrade-"));
  try {
    const storage = createFilesStorageService(root);
    const storagePath = storage.writeFile("p", "one", Buffer.from("one"));
    const other = storage.writeFile("other", "one", Buffer.from("two"));
    const input = { id: "one", storagePath, hash: null, byteLength: 3, mediaType: "text/plain" };
    await expect(importTextFileAsset(root, owner, { ...input, storagePath: other })).rejects.toThrow("path");
    await rm(storagePath);
    await symlink(other, storagePath);
    await expect(importTextFileAsset(root, owner, input)).rejects.toThrow("source");
    await rm(storagePath);
    await writeFile(storagePath, "one");
    await symlink(dirname(other), join(root, "asset-bytes"), "dir");
    await expect(importTextFileAsset(root, owner, input)).rejects.toThrow("directory");
    expect(await readFile(other, "utf8")).toBe("two");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
