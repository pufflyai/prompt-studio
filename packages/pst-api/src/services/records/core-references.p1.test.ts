import { expect, test } from "bun:test";
import { recordStorageFixture } from "../record-storage/storage.fixture";
import { coreItemReference } from "./references";

test("core item refs reach their declared owner through bounded durable reference pages", async () => {
  const f = await recordStorageFixture();
  try {
    const a = { ...f.owner, ownerId: "example.a" };
    const b = { ...f.owner, ownerId: "example.b" };
    const coreOwner = { ...f.owner, ownerId: "core" };
    for (const owner of [a, b])
      await f.records.registerKinds({ ...owner, kinds: { note: { refs: "links" }, other: {} } });
    for (const owner of [a, b])
      await f.records.forOwner(owner).commit({
        operationId: "create",
        edits: [{ id: "same", kind: "note", replace: { title: owner.ownerId } }],
      });
    const target = coreItemReference(a.ownerId, "note", "same");
    await f.records.forOwner(coreOwner).commit({
      operationId: "activity",
      edits: [0, 1, 2].map((n) => ({
        id: `entry-${n}`,
        kind: "activity",
        replace: { links: { [`resource:${target.target}`]: target.details } },
      })),
    });
    const query = {
      owner: coreOwner,
      target: target.target,
      dir: "in" as const,
      role: "resource",
      source: { ownerId: "core", kind: "activity" },
      limit: 2,
    };
    const first = await f.records.referencePage(query);
    expect(first.rows.map((row) => row.src)).toEqual(["core:entry-0", "core:entry-1"]);
    expect(first.next).not.toBeNull();
    await f.reopen();
    const second = await f.records.referencePage({ ...query, after: first.next! });
    expect(second.rows.map((row) => row.src)).toEqual(["core:entry-2"]);
    expect(second.next).toBeNull();
    expect((await f.records.forOwner(coreOwner).get("entry-0"))?.value.links).toEqual({
      [`resource:${target.target}`]: target.details,
    });
    await expect(f.records.referencePage({ ...query, target: "example.b:same", after: first.next! })).rejects.toThrow(
      "another reference query",
    );
  } finally {
    await f.close();
  }
});

test("extension values cannot opt into core cross-owner refs and core kind mismatches refuse atomically", async () => {
  const f = await recordStorageFixture();
  try {
    const a = { ...f.owner, ownerId: "example.a" };
    const b = { ...f.owner, ownerId: "example.b" };
    const coreOwner = { ...f.owner, ownerId: "core" };
    for (const owner of [a, b])
      await f.records.registerKinds({ ...owner, kinds: { note: { refs: "links" }, other: {} } });
    await f.records.forOwner(b).commit({ operationId: "target", edits: [{ id: "target", kind: "note", replace: {} }] });
    const target = coreItemReference(b.ownerId, "note", "target");
    await f.records.forOwner(a).commit({
      operationId: "spoof",
      edits: [{ id: "spoof", kind: "note", replace: { links: { [`resource:${target.target}`]: target.details } } }],
    });
    expect(
      (
        await f.records.referencePage({
          owner: coreOwner,
          target: target.target,
          dir: "in",
          source: { ownerId: a.ownerId },
          limit: 10,
        })
      ).rows,
    ).toEqual([]);
    const mismatch = coreItemReference(b.ownerId, "other", "target");
    await expect(
      f.records.forOwner(coreOwner).commit({
        operationId: "bad-kind",
        edits: [
          { id: "valid", kind: "activity", replace: { title: "must not survive" } },
          {
            id: "invalid",
            kind: "activity",
            replace: { links: { [`resource:${mismatch.target}`]: mismatch.details } },
          },
        ],
      }),
    ).rejects.toThrow("core_item_reference_kind_mismatch");
    expect(await f.records.forOwner(coreOwner).getMany(["valid", "invalid"])).toEqual([undefined, undefined]);
  } finally {
    await f.close();
  }
});
