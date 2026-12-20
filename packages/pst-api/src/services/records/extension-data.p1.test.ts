import { expect, test } from "bun:test";
import { join } from "node:path";
import { openStore } from "pstdio-records";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";

const owner = { projectId: "p", ownerId: "example.files" };

test("uninstall discovers completed uploads without a record after restart and scopes them to one owner", async () => {
  const f = createSqliteRecordsFixture();
  try {
    await f.records.forAssets(owner).stage({ operationId: "upload", source: new Blob(["retained"]) });
    await f.restart();
    expect(await f.extensionData.has({ ...owner, ownerId: "example.file" })).toBe(false);
    expect(await f.extensionData.has(owner)).toBe(true);
  } finally {
    await f.close();
  }
});

test("disconnected projects that previously joined retain owner records on explicit uninstall", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const kinds = { note: {} };
    await f.records.registerKinds({ ...owner, kinds });
    await f.records
      .forOwner(owner)
      .commit({ operationId: "create", edits: [{ id: "saved", kind: "note", replace: { title: "keep" } }] });
    await f.records.closeProject("p");
    const closed = openStore({ path: join(f.home, "records", "p", "project.db"), schema: {} });
    try {
      closed.commit({ meta: { joined: true } });
      await closed.durable();
    } finally {
      closed.close();
    }
    await f.records.registerKinds({ ...owner, kinds });
    await expectRejection(f.extensionData.clear(owner, () => {})).toThrow("synchronized");
    expect(await f.records.forOwner(owner).get("saved")).toMatchObject({ value: { title: "keep" } });
  } finally {
    await f.close();
  }
});
