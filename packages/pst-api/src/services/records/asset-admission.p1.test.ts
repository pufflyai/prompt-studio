import { expect, test } from "bun:test";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";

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
