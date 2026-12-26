import { expect, test } from "bun:test";
import { createMemoryRecords } from "./memory-records";

const kinds = { note: { indexes: [{ equality: ["status"], orderBy: ["title"] }], text: ["/body"], refs: "refs" } };

test("bounded windows, counts, cursors and owner-local references use declared real SQLite indexes", async () => {
  const f = createMemoryRecords({ kinds });
  try {
    await f.records.commit({
      operationId: "seed",
      edits: Array.from({ length: 5 }, (_, i) => ({
        id: String(i),
        kind: "note",
        replace: {
          title: `Title ${i}`,
          status: i < 4 ? "open" : "done",
          body: "Text",
          ...(i === 0 && { refs: { "context:1": {} } }),
        },
      })),
    });
    const request = { kind: "note", where: { status: "open" }, orderBy: "title", limit: 2, count: true };
    const first = await f.records.query(request);
    expect(first.rows.map((row) => row.id)).toEqual(["0", "1"]);
    expect(first.total).toBe(4);
    const second = await f.records.query({ ...request, after: first.next! });
    expect(second.rows.map((row) => row.id)).toEqual(["2", "3"]);
    expect(second.next).toBeNull();
    expect(await f.records.count({ kind: "note", where: { status: "open" } })).toBe(4);
    expect(await f.records.count({ kind: "note", groupBy: "status" })).toEqual({ done: 1, open: 4 });
    await expect(f.records.query({ ...request, where: { status: "done" }, after: first.next! })).rejects.toThrow(
      "another Records query",
    );
    await expect(f.records.query({ kind: "note", where: { body: "Text" }, limit: 1 })).rejects.toThrow(
      "declared equality",
    );
    expect(await f.records.refs("0", { dir: "out" })).toEqual([{ src: "0", role: "context", dst: "1" }]);
    const rows = await f.records.getMany(["0", "missing", "1"]);
    expect(rows.map((row) => row?.id)).toEqual(["0", undefined, "1"]);
    rows[0]!.value.title = "Caller mutation";
    expect((await f.records.get("0"))!.value.title).toBe("Title 0");
  } finally {
    await f.close();
  }
});

test("conditional writes retain disjoint edits, refuse stale paths and enforce atomic retries and tombstones", async () => {
  const f = createMemoryRecords({ kinds });
  try {
    const request = {
      operationId: "seed",
      edits: [{ id: "one", kind: "note", replace: { title: "Initial", status: "open", body: "A" } }],
    };
    expect(await f.records.commit(request)).toEqual({ operationId: "seed", state: "saved-locally" });
    const original = (await f.records.get("one"))!;
    await f.records.commit({
      operationId: "new-title",
      edits: [{ id: "one", kind: "note", set: { "/title": "Current" } }],
    });
    const refused = await f.records.commit({
      operationId: "stale",
      conditional: true,
      observed: original.at,
      edits: [{ id: "one", kind: "note", set: { "/title": "Stale" } }],
    });
    expect(refused).toMatchObject({ state: "refused", conflicts: [{ id: "one", path: "/title" }] });
    expect((await f.records.get("one"))!.value.title).toBe("Current");
    expect(
      await f.records.commit({
        operationId: "disjoint",
        conditional: true,
        observed: original.at,
        edits: [{ id: "one", kind: "note", set: { "/status": "done" } }],
      }),
    ).toMatchObject({ state: "saved-locally" });
    expect(await f.records.commit(request)).toEqual({ operationId: "seed", state: "saved-locally" });
    await expect(f.records.commit({ ...request, edits: [] })).rejects.toThrow("operation_id_reused");
    expect(await f.records.outcome("unknown")).toBeUndefined();
    await expect(
      f.records.commit({
        operationId: "invalid",
        edits: [
          { id: "new", kind: "note", replace: { title: "Must not exist" } },
          { id: "bad", kind: "undeclared", replace: {} },
        ],
      }),
    ).rejects.toThrow("Undeclared");
    expect(await f.records.get("new")).toBeUndefined();
    await f.records.commit({ operationId: "delete", edits: [{ id: "one", kind: "note", delete: true }] });
    await f.records.commit({ operationId: "revive", edits: [{ id: "one", kind: "note", replace: { title: "No" } }] });
    expect(await f.records.get("one")).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("fixture observations and bytes cannot cross instances, and migrations retry with stable identities", async () => {
  const a = createMemoryRecords({ kinds, runId: "run" }),
    b = createMemoryRecords({ kinds, runId: "run" });
  try {
    expect(a.records.projectId).toBe("proj-1");
    expect(a.records.ids.derive(1)).toBe(b.records.ids.derive(1));
    const differentOwner = createMemoryRecords({ kinds, runId: "run", ownerId: "other.owner" });
    try {
      expect(a.records.ids.derive(1)).not.toBe(differentOwner.records.ids.derive(1));
    } finally {
      await differentOwner.close();
    }
    const at = (await a.records.query({ kind: "note", limit: 1 })).at;
    await expect(b.records.commit({ operationId: "wrong-observation", observed: at, edits: [] })).rejects.toThrow(
      "another Records space",
    );
    const asset = await a.storage.assets.stage({ operationId: "asset", source: new Blob(["bytes"]) });
    await expect(
      b.records.commit({
        operationId: "foreign-asset",
        edits: [{ id: "a", kind: "note", replace: { file: { $asset: asset } } }],
      }),
    ).rejects.toThrow("not found");
    const calls: number[] = [],
      ids: string[] = [];
    await expect(
      a.records.migrate(1, async (previous, migration) => {
        calls.push(previous);
        ids.push(migration.id("stable"));
        throw new Error("Retry me");
      }),
    ).rejects.toThrow("Retry me");
    await a.records.migrate(1, async (previous, migration) => {
      calls.push(previous);
      ids.push(migration.id("stable"));
    });
    await a.records.migrate(1, async () => {
      throw new Error("Must not rerun");
    });
    expect(calls).toEqual([0, 0]);
    await expect(a.records.migrate(0, async () => {})).rejects.toThrow("downgrade");
    expect(ids[0]).toBe(ids[1]);
    const bytes = new Uint8Array([1, 2]);
    const file = await a.storage.files.put({ name: "file", data: bytes });
    bytes[0] = 9;
    expect([...(await a.storage.files.getBytes(file.id))]).toEqual([1, 2]);
  } finally {
    await a.close();
    await b.close();
  }
});

test("watch emits complete bounded windows, stops on abort and releases its initial read on close", async () => {
  const f = createMemoryRecords({ kinds });
  const windows: string[][] = [],
    controller = new AbortController();
  let next = Promise.withResolvers<void>();
  const stop = f.records.watch(
    { kind: "note", limit: 1 },
    (update) => {
      windows.push(update.rows.map((row) => row.id));
      next.resolve();
    },
    { signal: controller.signal },
  );
  try {
    await next.promise;
    next = Promise.withResolvers();
    await f.records.commit({ operationId: "first", edits: [{ id: "a", kind: "note", replace: {} }] });
    await next.promise;
    expect(windows).toEqual([[], ["a"]]);
    controller.abort();
    await f.records.commit({ operationId: "remove", edits: [{ id: "a", kind: "note", delete: true }] });
    expect(windows).toEqual([[], ["a"]]);
  } finally {
    stop();
    await f.close();
  }
  await expect(f.records.get("a")).rejects.toThrow("closed");
});

test("resource file groups survive replacement without including other owners' files", async () => {
  const f = createMemoryRecords({ kinds });
  try {
    const api = f.storage.files;
    const put = await api.put({ name: "same-name.md", data: new Uint8Array([4]) });

    const ticket = { type: "resource", id: "t1" };
    const attachment = await api.put({ name: "same-name.md", data: new Uint8Array([1, 2]) }, ticket);
    expect(await api.list(ticket)).toEqual([attachment]);
    expect(await api.list({ type: "resource", id: "t2" })).toEqual([]);
    expect(await api.list({ type: "import", id: "t1" })).toEqual([]);
    expect(await api.list()).toEqual([put]);
    await api.update(attachment.id, { name: "next.md", data: new Uint8Array([3]) });
    expect((await api.list(ticket)).map((file) => file.id)).toEqual([attachment.id]);
    expect(await api.getBytes(attachment.id)).toEqual(new Uint8Array([3]));
    await expect(api.list({ type: "resource", id: "" })).rejects.toThrow("scope");
    await api.delete(attachment.id);
    expect(await api.list(ticket)).toEqual([]);
  } finally {
    await f.close();
  }
});

test("deletion distinguishes an ordered tombstone from a missing or live record", async () => {
  const f = createMemoryRecords({ kinds: { task: {} } });
  try {
    const { records } = f;

    expect(await records.deletion("ticket")).toBeUndefined();
    await records.commit({
      operationId: "add",
      edits: [{ kind: "task", id: "ticket", replace: { title: "Example" } }],
    });
    expect(await records.deletion("ticket")).toBeUndefined();
    await records.commit({ operationId: "remove", edits: [{ kind: "task", id: "ticket", delete: true }] });
    expect(await records.get("ticket")).toBeUndefined();
    expect(await records.deletion("ticket")).toBe("deleted");
    expect(await records.deletion("unknown")).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("local guards check whole records including unedited dependencies and absent IDs before admission", async () => {
  const f = createMemoryRecords({ kinds });
  try {
    const { records } = f;
    const write = (title: string) =>
      records.commit({ operationId: title, edits: [{ kind: "note", id: "policy", replace: { title } }] });
    await write("allowed");
    const policy = (await records.get("policy"))!;
    const start = (id: string, operationId: string) =>
      records.commit({
        operationId,
        localGuards: [
          { id: "policy", at: policy.at },
          { id, at: null },
        ],
        edits: [{ id, kind: "note", replace: { status: "active" } }],
      });
    expect((await start("first", "a")).state).toBe("saved-locally");
    const guard = { recordId: policy.id, revision: policy.at };
    expect(f.checkSubmission(guard)).toBe(true);
    expect(f.checkSubmission({ ...guard, recordId: "missing" })).toBe(false);
    expect((await start("second", "b")).state).toBe("saved-locally");
    expect(await start("second", "c")).toMatchObject({
      state: "refused",
      conflicts: [{ id: "second", path: "#exists" }],
    });
    await write("blocked");
    expect(f.checkSubmission(guard)).toBe(false);
    expect(await start("third", "d")).toMatchObject({
      state: "refused",
      conflicts: [{ id: "policy", path: "#exists" }],
    });
    expect(await records.get("third")).toBeUndefined();
    expect((await start("first", "a")).state).toBe("saved-locally");
  } finally {
    await f.close();
  }
});
