import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAssetBytesStorage } from "pst-storage";
import { assetBytePaths } from "pst-storage/testing";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { recordAssetByteOwner } from "../record-storage/asset-identity";

test("asset member edits cannot bypass byte admission or leave an incomplete identity", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const owner = { projectId: "p", ownerId: "example.files" };
    await f.records.registerKinds({ ...owner, kinds: { file: {} } });
    const records = f.records.forOwner(owner);
    const asset = await f.records
      .forAssets(owner)
      .stage({ operationId: "bytes", source: new Blob(["abc"], { type: "text/plain" }) });
    await records.commit({
      operationId: "initial",
      edits: [{ id: "one", kind: "file", replace: { file: { $asset: asset } } }],
    });
    await expect(
      records.commit({
        operationId: "partial",
        edits: [{ id: "one", kind: "file", set: { "/file/$asset/sha256": "b".repeat(64) } }],
      }),
    ).rejects.toThrow();
    await expect(
      records.commit({
        operationId: "unset-member",
        edits: [{ id: "one", kind: "file", unset: ["/file/$asset/byteLength"] }],
      }),
    ).rejects.toThrow();
    await expect(
      records.commit({
        operationId: "missing-complete",
        edits: [{ id: "one", kind: "file", set: { "/file/$asset": { ...asset, sha256: "b".repeat(64) } } }],
      }),
    ).rejects.toThrow();
    expect((await records.get("one"))?.value).toEqual({ file: { $asset: asset } });
  } finally {
    await f.close();
  }
});

test("an evicted complete transfer can recover only its original bytes after restart", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const owner = { projectId: "p", ownerId: "example.files" };
    const operationId = "package";
    const request = { operationId, source: new Blob(["retained"], { type: "text/plain" }) };
    const asset = await f.records.forAssets(owner).stage(request);
    await createAssetBytesStorage(join(f.home, "storage")).removeProject("p");
    await f.restart();
    const assets = f.records.forAssets(owner);
    expect(await assets.getTransfer(operationId)).toMatchObject({
      status: "staging",
      expected: asset,
      uploadedByteLength: 0,
    });
    await expect(assets.stage({ operationId, source: new Blob(["replaced"], { type: "text/plain" }) })).rejects.toThrow(
      "operation_id_reused",
    );
    await expect(assets.verifyComplete([asset])).rejects.toThrow();
    expect(await assets.stage(request)).toEqual(asset);
    expect(await assets.getTransfer(operationId)).toMatchObject({ status: "complete", asset });
    expect(await new Response(await assets.read(asset)).text()).toBe("retained");
    const version = assetBytePaths(join(f.home, "storage"), recordAssetByteOwner(owner)).version(asset.sha256);
    await writeFile(version, "replaced");
    await expect(assets.getTransfer(operationId)).rejects.toThrow();
    await expect(assets.stage(request)).rejects.toThrow();
    expect(await readFile(version, "utf8")).toBe("replaced");
  } finally {
    await f.close();
  }
});
