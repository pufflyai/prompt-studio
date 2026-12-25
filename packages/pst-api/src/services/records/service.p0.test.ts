import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createSyncSpace } from "pst-sync/encryption";
import { openStore } from "pstdio-records";
import { createAppRecordsServices } from "./service";

const roots: string[] = [];
const close: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of close.splice(0).reverse()) await stop();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const setup = () => {
  const home = mkdtempSync(join(tmpdir(), "records-service-"));
  roots.push(home);
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  close.push(connection.close);
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  const create = () => {
    const manager = createAppRecordsServices(input);
    close.push(() => manager.records.close());
    return manager.records;
  };
  return { create, records: create(), home };
};
const kinds = { note: { indexes: [{ equality: ["status"], orderBy: ["rank"] }], text: ["/body"], refs: "links" } };

test("project owners use independent plain IDs, declared kinds and indexed windows", async () => {
  const { records } = setup();
  const a = { projectId: "p", ownerId: "example.a" };
  const b = { projectId: "p", ownerId: "example.b" };
  await records.registerKinds({ ...a, kinds });
  await records.registerKinds({ ...b, kinds });
  expect(await records.registeredKinds(a)).toEqual([{ kind: "note", indexes: [["id"], ["status", "rank"]] }]);
  const first = records.forOwner(a);
  const second = records.forOwner(b);
  await first.commit({
    operationId: "create",
    edits: [{ id: "same", kind: "note", replace: { title: "A", status: "open", rank: 1, body: "hello" } }],
  });
  await second.commit({
    operationId: "create",
    edits: [{ id: "same", kind: "note", replace: { title: "B", status: "open", rank: 1 } }],
  });
  expect((await first.get("same"))?.value.title).toBe("A");
  expect((await second.get("same"))?.value.title).toBe("B");
  expect((await first.getMany(["missing", "same"])).map((row) => row?.id)).toEqual([undefined, "same"]);
  await first.commit({
    operationId: "more",
    edits: [
      { id: "source", kind: "note", replace: { status: "open", rank: 2, links: { "context:same": true } } },
      { id: "same", kind: "note", text: { "/body": [{ kind: "text.insert", index: 5, text: "!" }] } },
    ],
  });
  expect((await first.get("same"))?.value.body).toBe("hello!");
  expect(await first.refs("source", { dir: "out" })).toEqual([{ src: "source", role: "context", dst: "same" }]);
  const page = await first.query({ kind: "note", where: { status: "open" }, orderBy: "rank", limit: 1, count: true });
  expect(page.rows.map((row) => row.id)).toEqual(["same"]);
  expect(page.total).toBe(2);
  expect(
    (
      await first.query({ kind: "note", where: { status: "open" }, orderBy: "rank", limit: 1, after: page.next! })
    ).rows.map((row) => row.id),
  ).toEqual(["source"]);
  await expect(
    second.query({ kind: "note", where: { status: "open" }, orderBy: "rank", limit: 1, after: page.next! }),
  ).rejects.toThrow("another records query");
  expect(await first.count({ kind: "note", groupBy: "status" })).toEqual({ open: 2 });
  await expect(first.query({ kind: "note", orderBy: "title", limit: 1 })).rejects.toThrow("declared equality");
  await expect(first.query({ kind: "note", where: { title: "A" }, orderBy: "rank", limit: 1 })).rejects.toThrow(
    "declared equality",
  );
  await expect(
    first.commit({ operationId: "foreign", edits: [{ id: "x", kind: "example.b/note", replace: {} }] }),
  ).rejects.toThrow("local name");
});

test("operation replay survives reopen and never rediffs the original request against newer state", async () => {
  const { records, create } = setup();
  const owner = { projectId: "p", ownerId: "example.a", runId: "stable-run" };
  await records.registerKinds({ ...owner, kinds });
  const first = records.forOwner(owner);
  const id = first.ids.derive("record");
  expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  const request = { operationId: "original", edits: [{ id, kind: "note", replace: { title: "First" } }] };
  const [a, b] = await Promise.all([first.commit(request), first.commit(request)]);
  expect(a).toEqual(b);
  await first.commit({ operationId: "newer", edits: [{ id, kind: "note", set: { "/title": "Newer" } }] });
  const rev = (await first.get(id))!.rev;
  await records.close();
  const reopened = create();
  const next = reopened.forOwner(owner);
  expect(next.ids.derive("record")).toBe(id);
  expect(await next.commit(request)).toEqual(a);
  expect((await next.get(id))?.value.title).toBe("Newer");
  expect((await next.get(id))?.rev).toBe(rev);
  await expect(
    next.commit({ ...request, edits: [{ id, kind: "note", replace: { title: "Changed request" } }] }),
  ).rejects.toThrow("operation_id_reused");
  expect(await next.outcome("never-authored")).toBeUndefined();
});

test("private asset bytes and records are durable and unavailable in another space", async () => {
  const { records, create } = setup();
  const owner = {
    projectId: "p",
    ownerId: "core",
    space: { type: "private" as const, userId: JSON.stringify(["https://manager.example", "user-a"]) },
  };
  await records.registerKinds({ ...owner, kinds: { "history-session": {} } });
  const asset = await records
    .forAssets(owner)
    .stage({ operationId: "chunk", source: new Blob(["transcript bytes"], { type: "text/plain" }) });
  expect((await records.forAssets(owner).getTransfer("chunk"))?.status).toBe("complete");
  await records.forOwner(owner).commit({
    operationId: "publish",
    edits: [{ id: "session", kind: "history-session", replace: { transcript: { $asset: asset } } }],
  });
  await expect(records.forAssets({ projectId: "p", ownerId: "core" }).verifyComplete([asset])).rejects.toThrow();
  const otherManager = {
    ...owner,
    space: { ...owner.space, userId: JSON.stringify(["https://other.example", "user-a"]) },
  };
  expect(await records.forOwner(otherManager).get("session")).toBeUndefined();
  await expect(records.forAssets(otherManager).verifyComplete([asset])).rejects.toThrow();
  await records.close();
  const reopened = create();
  expect((await reopened.forOwner(owner).get("session"))?.value.transcript).toEqual({ $asset: asset });
  expect(await new Response(await reopened.forAssets(owner).read(asset)).text()).toBe("transcript bytes");
  expect((await reopened.forAssets(owner).getTransfer("chunk"))?.status).toBe("complete");
});

test("conditional local overlap refuses the second deletion while disjoint paths still merge", async () => {
  const { records } = setup();
  const owner = { projectId: "p", ownerId: "example.views" };
  await records.registerKinds({ ...owner, kinds: { view: {}, membership: {} } });
  const a = records.forOwner(owner);
  const b = records.forOwner(owner);
  await a.commit({
    operationId: "initial",
    edits: [
      { id: "a", kind: "view", replace: { title: "A", rank: 0 } },
      { id: "b", kind: "view", replace: { title: "B" } },
      { id: "members", kind: "membership", replace: { members: { a: true, b: true } } },
    ],
  });
  const observed = (await a.query({ kind: "view", limit: 10 })).at;
  const outcomes = await Promise.all([
    a.commit({
      operationId: "remove-a",
      observed,
      conditional: true,
      edits: [
        { id: "a", kind: "view", delete: true },
        { id: "members", kind: "membership", set: { "/members": { b: true } } },
      ],
    }),
    b.commit({
      operationId: "remove-b",
      observed,
      conditional: true,
      edits: [
        { id: "b", kind: "view", delete: true },
        { id: "members", kind: "membership", set: { "/members": { a: true } } },
      ],
    }),
  ]);
  expect(outcomes.map((outcome) => outcome.state)).toEqual(["saved-locally", "refused"]);
  expect(await a.count({ kind: "view" })).toBe(1);
  const next = (await a.get("b"))!.at;
  expect(
    (
      await a.commit({
        operationId: "title",
        conditional: true,
        observed: next,
        edits: [{ id: "b", kind: "view", set: { "/title": "Updated" } }],
      })
    ).state,
  ).toBe("saved-locally");
  expect(
    (
      await b.commit({
        operationId: "rank",
        conditional: true,
        observed: next,
        edits: [{ id: "b", kind: "view", set: { "/rank": 1 } }],
      })
    ).state,
  ).toBe("saved-locally");
});

test("an offline joined space protects local pending overlaps and expires old observations on reopen", async () => {
  const { records, create, home } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  await records.registerKinds({ ...owner, kinds: { note: {} } });
  await records
    .forOwner(owner)
    .commit({ operationId: "initial", edits: [{ id: "a", kind: "note", replace: { title: "Before" } }] });
  await records.close();
  const store = openStore({ path: join(home, "records", "p", "project.db"), schema: {} });
  store.commit({ meta: { joined: true, epoch: 1, relayStateId: "state" } });
  await store.durable();
  store.close();
  const onlineHistory = create();
  const a = onlineHistory.forOwner(owner);
  const observed = (await a.get("a"))!.at;
  const request = {
    operationId: "first",
    conditional: true,
    observed,
    edits: [{ id: "a", kind: "note", set: { "/title": "Pending" } }],
  };
  expect((await a.commit(request)).state).toBe("offline");
  expect(
    (
      await a.commit({
        ...request,
        operationId: "second",
        edits: [{ id: "a", kind: "note", set: { "/title": "Overwrite" } }],
      })
    ).state,
  ).toBe("refused");
  expect((await a.get("a"))?.value.title).toBe("Pending");
  await onlineHistory.close();
  const reopened = create().forOwner(owner);
  expect((await reopened.commit(request)).state).toBe("offline");
  await expect(reopened.commit({ ...request, operationId: "expired" })).rejects.toThrow("observation_expired");
});

test("the public two-argument position generator stays unique across owners and app reopen", async () => {
  const home = mkdtempSync(join(tmpdir(), "records-positions-"));
  roots.push(home);
  const make = () => {
    const connection = openSqliteDatabase({ home, experimental: true });
    close.push(connection.close);
    const local = createSqliteCoreServices(connection.db);
    if (!local.projects.get("p")) local.projects.create({ id: "p", name: "Project" });
    const manager = createAppRecordsServices({
      home,
      storageRoot: join(home, "storage"),
      deviceId: "same-device",
      local,
    });
    close.push(() => manager.records.close());
    return { connection, records: manager.records };
  };
  const first = make();
  const a = first.records.forOwner({ projectId: "p", ownerId: "example.a" });
  const b = first.records.forOwner({ projectId: "p", ownerId: "example.b" });
  const one = a.positions.between(null, null);
  const two = b.positions.between(null, null);
  expect(one).not.toBe(two);
  const [low, high] = [one, two].sort();
  const middle = a.positions.between(low!, high!);
  expect(low! < middle && middle < high!).toBe(true);
  await first.records.close();
  first.connection.close();
  const reopened = make().records.forOwner({ projectId: "p", ownerId: "example.a" });
  expect([one, two, middle]).not.toContain(reopened.positions.between(null, null));
});

test("a collaborative document can grow past the structured record budget and reopen through the owner API", async () => {
  const { records, create } = setup();
  const owner = { projectId: "p", ownerId: "example.notes" };
  await records.registerKinds({ ...owner, kinds });
  const notes = records.forOwner(owner);
  const body = "paragraph\n".repeat(120_000);
  await notes.commit({
    operationId: "document",
    edits: [{ id: "large", kind: "note", replace: { status: "open", rank: 1, body } }],
  });
  await notes.commit({
    operationId: "append",
    edits: [
      { id: "large", kind: "note", text: { "/body": [{ kind: "text.insert", index: body.length, text: "end" }] } },
    ],
  });
  await records.close();
  const next = create().forOwner(owner);
  const page = await next.query({ kind: "note", where: { status: "open" }, orderBy: "rank", limit: 1 });
  expect(page.rows[0].value.body === `${body}end`).toBe(true);
  expect((await next.get("large"))?.value.body === `${body}end`).toBe(true);
});

test("repairing a missing offline edit allows the same manager to reopen the project", async () => {
  const { records, create, home } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  await records.registerKinds({ ...owner, kinds });
  await records.close();
  const path = join(home, "records", "p", "project.db");
  const store = openStore({ path, schema: {} });
  store.commit({ meta: { joined: true, epoch: 1, relayStateId: "state" } });
  await store.durable();
  store.close();
  const offline = create();
  await offline.forOwner(owner).commit({
    operationId: "draft",
    edits: [{ id: "draft", kind: "note", replace: { body: "unsynced" } }],
  });
  await offline.close();
  const documents = `${path}.documents`;
  const backup = join(home, "backup");
  renameSync(documents, backup);
  const retry = create();
  await expect(retry.projectCreated("p")).rejects.toThrow(/ENOENT/);
  renameSync(backup, documents);
  await retry.projectCreated("p");
  expect((await retry.forOwner(owner).get("draft"))?.value.body).toBe("unsynced");
});

test("converted projects keep edits pending before a relay connects and after a failed connection", async () => {
  const { records, create, home } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  await records.registerKinds({ ...owner, kinds });
  await records.close();
  const path = join(home, "records", "p", "project.db");
  const source = openStore({ path, schema: {} });
  const legacy = {
    state: "converted",
    projectId: "p",
    spaceOwner: null,
    origin: "https://relay.example.invalid",
    owners: [],
  };
  source.commit({ meta: { legacy } });
  await source.durable();
  source.close();
  const next = create();
  const notes = next.forOwner(owner);
  const write = (id: string) =>
    notes.commit({ operationId: id, edits: [{ id, kind: "note", replace: { title: id } }] });
  expect(await write("before")).toMatchObject({ state: "offline" });
  const syncSpace = await createSyncSpace({
    projectId: "p",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const stop = new AbortController();
  await expect(
    next.connectSpace({
      projectId: "p",
      syncSpace,
      origin: legacy.origin,
      signal: stop.signal,
      access: async () => {
        stop.abort(new Error("offline"));
        throw stop.signal.reason;
      },
    }),
  ).rejects.toThrow();
  expect(await write("after")).toMatchObject({ state: "offline" });
  await next.close();
  const reopened = create();
  expect(await reopened.forOwner(owner).outcome("before")).toMatchObject({ state: "offline" });
  expect((await reopened.forOwner(owner).get("after"))?.value.title).toBe("after");
  await reopened.close();
  const verified = openStore({ path, schema: {} });
  try {
    expect(verified.meta()).toMatchObject({ joined: false, legacy, appliedSeq: 0 });
    expect(verified.pending().map(({ save, batch }) => [save.base, batch])).toEqual([
      [0, null],
      [0, null],
    ]);
  } finally {
    verified.close();
  }
});

test("owner windows and counts reject internal scans even on a primary key lookup", async () => {
  const { records } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  await records.registerKinds({ ...owner, kinds });
  const api = records.forOwner(owner);
  for (const extra of [{ offset: 1000000 }, { prefix: { field: "body", value: "x" } }]) {
    const query = { kind: "note", ...extra };
    await expect(api.query({ ...query, limit: 1 })).rejects.toThrow("Unsupported record query");
    await expect(api.count({ ...query, where: { id: "missing" } })).rejects.toThrow("Unsupported record query");
  }
});

test("read floods across invocations yield to another owner and queued reads observe cancellation", async () => {
  const { records } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  const peer = { ...owner, ownerId: "example.b" };
  await records.registerKinds({ ...owner, kinds });
  await records.registerKinds({ ...peer, kinds });
  const other = records.forOwner(peer);
  await other.commit({ operationId: "seed", edits: [{ kind: "note", id: "one", replace: { title: "ready" } }] });
  const ctrl = new AbortController();
  const calls = [0, 1].map((id) => records.forOwner({ ...owner, signal: ctrl.signal, runId: String(id) }));
  let done = 0;
  const flood = Promise.allSettled(
    Array.from({ length: 256 }, (_, i) => calls[i % 2].query({ kind: "note", limit: 1 }).then(() => ++done)),
  );
  expect((await other.get("one"))?.value.title).toBe("ready");
  expect(done).toBeLessThan(32);
  ctrl.abort(new Error("stop reads"));
  const results = await flood;
  const errors = results.flatMap((r) => (r.status === "rejected" ? [r.reason.message] : []));
  expect(errors).toContain("stop reads");
  expect(errors).toContain("Records busy");
  const fresh = records.forOwner(owner);
  await expect(fresh.query({ kind: "invalid", limit: 1 })).rejects.toThrow("Undeclared");
  expect((await fresh.query({ kind: "note", limit: 1 })).rows).toEqual([]);
});

test("a saturated writer rejects before admission, leaves reads available and can retry after drain", async () => {
  const { records, create } = setup();
  const owner = { projectId: "p", ownerId: "example.a" };
  await records.registerKinds({ ...owner, kinds });
  const api = records.forOwner(owner);
  const request = (i: number) => ({
    operationId: `save-${i}`,
    edits: [{ kind: "note", id: String(i), replace: { title: String(i) } }],
  });
  const burst = Promise.allSettled(
    Array.from({ length: 32 }, (_, i) => records.forOwner({ ...owner, runId: String(i) }).commit(request(i))),
  );
  await api.get("0");
  const results = await burst;
  const refused = results.findIndex((r) => r.status === "rejected" && r.reason.message === "Records busy");
  expect(refused).toBeGreaterThan(0);
  expect(await api.get(String(refused))).toBeUndefined();
  expect(await api.outcome(request(refused).operationId)).toBeUndefined();
  await api.commit(request(refused));
  await records.close();
  const reopened = create().forOwner(owner);
  expect((await reopened.get(String(refused)))?.value.title).toBe(String(refused));
  expect(await reopened.count({ kind: "note" })).toBe(results.filter((r) => r.status === "fulfilled").length + 1);
});

test("owner reads require a complete ordered seek and never scan file-backed text via an index declaration", async () => {
  const { records } = setup();
  const owner = { projectId: "p", ownerId: "example.query" };
  await records.registerKinds({
    ...owner,
    kinds: {
      note: {
        text: ["/body", "/nested/page"],
        indexes: [{ equality: ["status"], orderBy: ["rank"] }, { orderBy: ["body"] }, { orderBy: ["nested"] }],
      },
    },
  });
  const api = records.forOwner(owner);
  await api.commit({
    operationId: "one",
    edits: [{ kind: "note", id: "one", replace: { status: "open", rank: 2, body: "test", nested: { page: "draft" } } }],
  });
  const q = { kind: "note", limit: 1 };
  await expect(api.query({ ...q, orderBy: "status" })).rejects.toThrow("declared equality");
  for (const field of ["body", "/body", "nested", "/nested"]) {
    await expect(api.query({ ...q, orderBy: field })).rejects.toThrow("declared equality");
    await expect(api.query({ ...q, where: { [field]: "test" } })).rejects.toThrow("declared equality");
    await expect(api.count({ kind: "note", groupBy: field })).rejects.toThrow("declared equality");
  }
  expect((await api.query({ ...q, where: { status: "open" }, orderBy: "rank" })).rows[0].value.body).toBe("test");
  expect((await api.query({ ...q, where: { id: "one", body: "test" } })).rows[0].id).toBe("one");
  expect(await api.count({ kind: "note", groupBy: "status" })).toEqual({ open: 1 });
});
