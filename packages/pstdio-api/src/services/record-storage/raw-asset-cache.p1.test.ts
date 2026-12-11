import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { assetBytePaths } from "pstdio-storage/testing";
import { createSpaceAssetTransfers } from "../records/assets";
import { requestHash } from "../records/identity";
import { cipherAssetByteOwner } from "./asset-identity";
import { removeRecordCipherCache, removeRecordRawTransfers } from "./raw-assets";
import { rawAssetFixture } from "./raw-assets.fixture";

const asset = (text: string) => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  byteLength: Buffer.byteLength(text),
  mediaType: "application/octet-stream",
});
const stream = (text: string) => new Blob([text]).stream();
const interrupted = () =>
  new ReadableStream<Uint8Array>(
    {
      start(controller) {
        controller.enqueue(new TextEncoder().encode("abc"));
      },
      pull(controller) {
        controller.error(new Error("interrupted body"));
      },
    },
    { highWaterMark: 0 },
  );

test("cipher cache cleanup cannot delete identical original bytes or another owner's cache", async () => {
  for (const space of [
    undefined,
    { type: "private" as const, userId: JSON.stringify(["https://manager.test/path", "account"]) },
  ]) {
    const f = await rawAssetFixture({ projectId: "project", ownerId: "example.files", space });
    try {
      const expected = asset("identical original and cipher bytes");
      await f.raw.receive(expected, async () => stream("identical original and cipher bytes"));
      await f.raw.cipher.receive(expected, async () => stream("identical original and cipher bytes"));
      await f.rawFor("other.files").cipher.receive(expected, async () => stream("identical original and cipher bytes"));
      const input = { storageRoot: f.root, owner: f.input.owner, assets: [expected] };
      await expect(removeRecordCipherCache({ ...input, signal: AbortSignal.abort() })).rejects.toMatchObject({
        name: "AbortError",
      });
      await f.raw.cipher.verifyComplete([expected]);
      await f.reopen();
      await removeRecordCipherCache(input);
      await removeRecordCipherCache(input);
      await expect(f.raw.cipher.verifyComplete([expected])).rejects.toThrow("missing");
      expect(await new Response(await f.raw.read(expected)).text()).toBe("identical original and cipher bytes");
      expect(await new Response(await f.rawFor("other.files").cipher.read(expected)).text()).toBe(
        "identical original and cipher bytes",
      );
    } finally {
      await f.close();
    }
  }
});

test("cipher cleanup preserves corrupt cache evidence and every original version", async () => {
  const f = await rawAssetFixture();
  try {
    const expected = asset("correct");
    await f.raw.receive(expected, async () => stream("correct"));
    await f.raw.cipher.receive(expected, async () => stream("correct"));
    const path = assetBytePaths(f.root, cipherAssetByteOwner(f.input.owner)).version(expected.sha256);
    await writeFile(path, "invalid");
    await expect(
      removeRecordCipherCache({ storageRoot: f.root, owner: f.input.owner, assets: [expected] }),
    ).rejects.toThrow("integrity");
    expect(await readFile(path, "utf8")).toBe("invalid");
    expect(await new Response(await f.raw.read(expected)).text()).toBe("correct");
  } finally {
    await f.close();
  }
});

test("post-drain transfer cleanup removes only the selected internal byte domain", async () => {
  const f = await rawAssetFixture();
  try {
    const expected = asset("abcdef");
    await expect(f.raw.receive(expected, async () => interrupted())).rejects.toThrow("interrupted");
    await expect(f.raw.cipher.receive(expected, async () => interrupted())).rejects.toThrow("interrupted");
    const originalId = requestHash(["original", expected]);
    const cipherId = requestHash(["cipher", expected]);
    const publicTransfers = createSpaceAssetTransfers(f.input);
    await publicTransfers.begin(cipherId, asset("public"));
    await publicTransfers.append(cipherId, 0, stream("pu"));
    await removeRecordRawTransfers({
      storageRoot: f.root,
      owner: f.input.owner,
      transfers: [{ operationId: cipherId, domain: "cipher" }],
    });
    await f.reopen();
    let originalOffset = -1;
    await f.raw.receive(expected, async (offset) => {
      originalOffset = offset;
      return stream("abcdef".slice(offset));
    });
    let cipherOffset = -1;
    await f.raw.cipher.receive(expected, async (offset) => {
      cipherOffset = offset;
      return stream("abcdef".slice(offset));
    });
    expect(originalOffset).toBe(3);
    expect(cipherOffset).toBe(0);
    expect(await publicTransfers.get(cipherId)).toMatchObject({ status: "staging", uploadedByteLength: 2 });
    expect(await f.references.getTransfer(f.input.owner.ownerId, originalId, "original")).toMatchObject({
      status: "complete",
      domain: "original",
    });
    expect(await f.references.getTransfer(f.input.owner.ownerId, cipherId, "cipher")).toMatchObject({
      status: "complete",
      domain: "cipher",
    });
  } finally {
    await f.close();
  }
});
