import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resolveFileStoragePath } from "../storage/paths";
import { adoptExtensionAsset } from "./adopt-extension-asset";

const asset = { sha256: createHash("sha256").update("bytes").digest("hex"), byteLength: 5, mediaType: "text/plain" };
test("a corrupt extension stream never publishes bytes, even at the expected size", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-adopt-"));
  try {
    const path = resolveFileStoragePath(root, "p", "file");
    await expect(
      adoptExtensionAsset(root, "p", "file", asset, async () => new Blob(["wrong"]).stream()),
    ).rejects.toThrow("extension file");
    expect(existsSync(path)).toBe(false);
    await adoptExtensionAsset(root, "p", "file", asset, async () => new Blob(["bytes"]).stream());
    expect(await readFile(path, "utf8")).toBe("bytes");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("a retry after publishing the local file completes the original link before rechecking it", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-adopt-"));
  try {
    const path = resolveFileStoragePath(root, "p", "file");
    const temporary = join(dirname(path), ".adopt-ZmlsZQ.tmp");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, "bytes");
    await link(temporary, path);
    const retry = () =>
      adoptExtensionAsset(root, "p", "file", asset, async () => {
        throw new Error("unexpected second copy");
      });
    expect(await retry()).toBe(path);
    expect(existsSync(temporary)).toBe(false);
    await writeFile(path, "other");
    await expect(retry()).rejects.toThrow("checksum");
    expect(await readFile(path, "utf8")).toBe("other");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
