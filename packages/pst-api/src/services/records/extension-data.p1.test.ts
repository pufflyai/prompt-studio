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

test("local uninstall retires the owner's number only after unrelated links are gone, and never reuses it", async () => {
  const f = createSqliteRecordsFixture();
  const other = { projectId: "p", ownerId: "example.other" };
  const resource = { projectId: "p", extensionId: owner.ownerId, kind: "file", id: "a" };
  const source = { projectId: "p", extensionId: other.ownerId, kind: "note", id: "source" };
  const request = { ...resource, prefix: "FL", operationId: "one", record: { kind: "note", value: { title: "One" } } };
  const kinds = { note: { refs: "links" } };
  try {
    await f.records.registerKinds({ ...owner, kinds });
    await f.records.registerKinds({ ...other, kinds });
    await f.records
      .forOwner(other)
      .commit({ operationId: "create", edits: [{ id: source.id, kind: "note", replace: {} }] });
    expect((await f.core.resourceNumbers.allocate(request)).shorthand).toBe("FL-1");
    const from = { ...source, type: source.kind };
    const to = { ...resource, type: resource.kind };
    await f.core.resourceEdges.add(from, [to]);
    await expectRejection(f.extensionData.clear(owner, () => {})).toThrow("Other records still reference");
    expect((await f.core.resourceNumbers.identity(resource))?.shorthand).toBe("FL-1");
    const existing = await f.core.resourceEdges.find(from, [to]);
    await f.core.resourceEdges.removeValidated(from, [to], existing);
    await f.extensionData.clear(owner, () => {});
    await f.restart();
    expect(await f.extensionData.has(owner)).toBe(false);
    expect(await f.records.forOwner(other).get(source.id)).toBeDefined();
    await f.records.registerKinds({ ...owner, kinds });
    expect((await f.core.resourceNumbers.allocate({ ...request, id: "b", operationId: "two" })).shorthand).toBe("FL-2");
    await f.records
      .forOwner(owner)
      .commit({ operationId: "reuse", edits: [{ id: resource.id, kind: "note", replace: {} }] });
    expect(await f.core.resourceNumbers.identity(resource)).toBeNull();
  } finally {
    await f.close();
  }
});

test("an older extension cannot silently accept a newer migration checkpoint", async () => {
  const f = createSqliteRecordsFixture();
  try {
    await f.records.forOwner(owner).migrate(2, async () => {});
    await f.restart();
    await expect(f.records.forOwner(owner).migrate(1, async () => {})).rejects.toThrow("downgrade");
    await f.records.forOwner(owner).migrate(2, async () => {
      throw new Error("Unexpected rerun");
    });
  } finally {
    await f.close();
  }
});

test("clearing an owner retires every migration receipt without affecting another owner", async () => {
  const f = createSqliteRecordsFixture();
  const other = { ...owner, ownerId: "example.other" };
  try {
    for (const target of [owner, other]) {
      await f.records.forOwner(target).migrate(1, async () => {});
      await f.records.forOwner(target).migrate(2, async () => {});
    }
    await f.extensionData.clear(owner, () => {});
    await f.restart();
    const seen: number[] = [];
    for (const version of [1, 1, 2]) {
      await f.records.forOwner(owner).migrate(version, async (previous) => {
        seen.push(previous);
      });
    }
    expect(seen).toEqual([0, 1]);
    await f.records.forOwner(other).migrate(2, async () => {
      throw new Error("Other owner lost its checkpoint");
    });
  } finally {
    await f.close();
  }
});
