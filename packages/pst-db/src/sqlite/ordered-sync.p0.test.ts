import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace } from "pst-sync/encryption";
import { createRelay } from "../services/extension-storage/record-stream-relay.fixture";
import { openRecordStore } from "./record-store";

const scope = { accountId: "account", extensionId: "example.cards", workbenchId: "project" };
const spaceFor = (account = scope.accountId, project = scope.workbenchId) =>
  createSyncSpace({
    projectId: project,
    spaceOwner: account,
    keys: [{ generation: 1, secret: "A".repeat(43) }],
  });
const setup = async () => {
  const root = mkdtempSync(join(tmpdir(), "sqlite-sync-"));
  const space = await spaceFor();
  const host = createRelay();
  const open = (name: string) =>
    openRecordStore({
      scope,
      layout: "cards",
      path: join(root, name),
      project: (value, id) => ({ position: id, group: "all", fields: value }),
      verifyComplete: async () => {
        throw Error("unexpected asset");
      },
    });
  const a = open("a");
  const b = open("b");
  const connect = (db: typeof a) => db.stream({ space, epoch: "shared", relay: host.relay });
  return {
    a,
    b,
    host,
    connect,
    open,
    [Symbol.dispose]() {
      a.close();
      b.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
};
const seed = { operationId: "seed", edits: [{ recordId: "r", replace: { title: "first", status: "open" } }] };

test("devices converge after disjoint offline saves, interrupted upload and duplicate delivery", async () => {
  using f = await setup();
  const { a, b, host, open, connect } = f;
  const first = await connect(a);
  const second = await connect(b);
  await a.commit(seed);
  await first.push();
  expect(a.pending(1)).toHaveLength(1);
  await first.pull();
  await second.pull();
  expect(await b.read("r")).toEqual(await a.read("r"));
  const state = await b.read("r");
  const offline = {
    operationId: "mine",
    edits: [{ recordId: "r", expectedRevision: state.revision, set: { "/title": "mine" } }],
  };
  await b.commit(offline);
  host.failUpdates(true);
  await expect(second.push()).rejects.toThrow("Network unavailable");
  b.close();
  host.failUpdates(false);
  await a.commit({ operationId: "other", edits: [{ recordId: "r", set: { "/status": "done" } }] });
  await first.push();
  using resumed = open("b");
  const peer = await connect(resumed);
  await peer.pull();
  expect((await resumed.read("r")).value).toEqual({ title: "mine", status: "done" });
  expect(resumed.pending(10).map((operation) => operation.operationId)).toEqual(["mine"]);
  await peer.push();
  await peer.push();
  await peer.pull();
  await first.pull();
  expect(resumed.pending(10)).toHaveLength(0);
  expect(await resumed.commit(offline)).toEqual({ state: "accepted" });
  expect(await resumed.read("r")).toEqual(await a.read("r"));
  expect(resumed.page(1).rows).toEqual(a.page(1).rows);
  expect(first.cursor()).toEqual(peer.cursor());
});

test("conflicting conditional siblings and a dependent save are refused together without losing the request", async () => {
  using f = await setup();
  const { a, b, connect } = f;
  const first = await connect(a);
  const second = await connect(b);
  await a.commit(seed);
  await first.push();
  await first.pull();
  await second.pull();
  const revision = (await a.read("r")).revision;
  const change = (title: string) => ({ recordId: "r", expectedRevision: revision, set: { "/title": title } });
  await a.commit({ operationId: "winner", edits: [change("winner")] });
  const losing = { operationId: "loser", edits: [change("loser"), { recordId: "child", replace: { id: "child" } }] };
  await b.commit(losing);
  const dependent = {
    operationId: "next",
    edits: [{ recordId: "r", expectedRevision: (await b.read("r")).revision, set: { "/title": "next" } }],
  };
  await b.commit(dependent);
  await first.push();
  await second.push();
  await second.pull();
  await second.push();
  await second.pull();
  await first.pull();
  expect(await b.commit(losing)).toEqual({ state: "refused" });
  expect(await b.commit(dependent)).toEqual({ state: "refused" });
  expect((await b.read("child")).exists).toBe(false);
  expect(await b.read("r")).toEqual(await a.read("r"));
  expect(b.pending(10)).toHaveLength(0);
  expect(second.refused("loser")?.operationId).toBe("loser");
});

test("wrong account, project, epoch, and damaged frames cannot advance a cursor", async () => {
  using f = await setup();
  const { a, b, connect, host } = f;
  const first = await connect(a);
  const second = await connect(b);
  const open = async (space: Awaited<ReturnType<typeof spaceFor>>, epoch = "shared") =>
    b.stream({ space, epoch, relay: host.relay });
  await expect(open(await spaceFor("other"))).rejects.toThrow("owner");
  await expect(open(await spaceFor("account", "elsewhere"))).rejects.toThrow("owner");
  await expect(open(await spaceFor(), "other")).rejects.toThrow("epoch");
  await a.commit(seed);
  await first.push();
  const update = host.updates()[0]!;
  const payload = update.payload;
  update.payload = "bad";
  await expect(second.pull()).rejects.toThrow();
  expect(second.cursor()).toBe(0);
  expect((await b.read("r")).exists).toBe(false);
  update.payload = payload;
  await second.pull();
  expect(second.cursor()).toBe(1);
});

test("the same account and project cannot send a pending edit through a different document key", async () => {
  using f = await setup();
  await f.connect(f.a);
  await f.a.commit(seed);
  const other = await createSyncSpace({
    projectId: "project",
    spaceOwner: "account",
    keys: [{ generation: 1, secret: "B".repeat(43) }],
  });
  await expect(f.a.stream({ space: other, epoch: "shared", relay: f.host.relay })).rejects.toThrow("document");
  expect(f.a.pending(1)).toHaveLength(1);
  expect(f.host.updates()).toHaveLength(0);
});

test("an unsupported file edit cannot disappear from the outbox or advance either cursor", async () => {
  using f = await setup();
  const { a, connect, host } = f;
  const stream = await connect(a);
  await a.commit({ operationId: "file", edits: [{ recordId: "r", asset: null }] });
  await expect(stream.push()).rejects.toThrow("Unsupported");
  expect(host.updates()).toHaveLength(0);
  expect(stream.cursor()).toBe(0);
  expect(a.pending(1)).toHaveLength(1);
});

test("an observation of a pending save is still current after its exact receipt and a restored record can sync", async () => {
  using f = await setup();
  const { a, b, connect } = f;
  const sender = await connect(a);
  const receiver = await connect(b);
  await a.commit(seed);
  const expectedRevision = (await a.read("r")).revision;
  await sender.push();
  await sender.pull();
  expect(
    await a.commit({
      operationId: "change",
      edits: [{ recordId: "r", expectedRevision, set: { "/title": "updated" } }],
    }),
  ).toEqual({ state: "pending" });
  await sender.push();
  await sender.pull();
  await a.commit({ operationId: "delete", edits: [{ recordId: "r", deleted: true }] });
  await sender.push();
  await sender.pull();
  await a.commit({ operationId: "restore", edits: [{ recordId: "r", deleted: false }] });
  await sender.push();
  await sender.pull();
  await receiver.pull();
  expect((await b.read("r")).value).toEqual({ title: "updated", status: "open" });
  expect(a.pending(1)).toHaveLength(0);
});

test("a missing tail fails and paginated downloads read every sequence", async () => {
  using f = await setup();
  const sender = await f.connect(f.a);
  const peer = await f.connect(f.b);
  await f.a.commit(seed);
  await f.a.commit({ operationId: "second", edits: [{ recordId: "b", replace: { title: "next" } }] });
  await sender.push();
  const read = f.host.relay.read;
  let more = false;
  f.host.relay.read = async (after) => {
    const page = await read(after);
    if (page.status !== "updates") throw Error("unexpected state");
    return { ...page, updates: page.updates.slice(0, 1), more: more && page.updates.length > 1 };
  };
  await expect(peer.pull()).rejects.toThrow("every update");
  expect(peer.cursor()).toEqual(0);
  more = true;
  await peer.pull();
  expect(peer.cursor()).toEqual(2);
  expect((await f.b.read("b")).value).toEqual({ title: "next" });
});

test("an unconditional concurrent update keeps a durable description of paths replaced by the relay order", async () => {
  using f = await setup();
  const sender = await f.connect(f.a);
  const peer = await f.connect(f.b);
  await f.a.commit(seed);
  await sender.push();
  await sender.pull();
  await peer.pull();
  const save = (value: string) => ({ operationId: value, edits: [{ recordId: "r", set: { "/title": value } }] });
  await f.a.commit(save("winner"));
  await f.b.commit(save("loser"));
  await sender.push();
  await peer.push();
  await peer.pull();
  f.b.close();
  using reopened = f.open("b");
  expect((await reopened.read("r")).value).toEqual({ title: "winner", status: "open" });
  expect((await f.connect(reopened)).replaced("loser")).toEqual([
    { recordId: "r", paths: ["/value/title"], whole: false },
  ]);
});

test("an edit of a dependent child cannot expose part of a suppressed group", async () => {
  using f = await setup();
  const sender = await f.connect(f.a);
  const peer = await f.connect(f.b);
  await f.a.commit(seed);
  await sender.push();
  await sender.pull();
  await peer.pull();
  const expectedRevision = (await f.b.read("r")).revision;
  await f.b.commit({
    operationId: "parent",
    edits: [
      { recordId: "r", expectedRevision, set: { "/title": "local" } },
      { recordId: "child", replace: { title: "child" } },
    ],
  });
  await f.b.commit({ operationId: "later", edits: [{ recordId: "child", set: { "/status": "modified" } }] });
  await f.a.commit({ operationId: "remote", edits: [{ recordId: "r", set: { "/title": "remote" } }] });
  await sender.push();
  await peer.pull();
  expect((await f.b.read("child")).exists).toBe(false);
  expect(f.b.pending(10)).toHaveLength(2);
});

test("a grouped delete does not charge old tombstones against the write limit", async () => {
  using f = await setup();
  const sender = await f.connect(f.a);
  const peer = await f.connect(f.b);
  const ids = Array.from({ length: 20 }, (_, i) => `id${i}`);
  for (const recordId of ids)
    await f.a.commit({ operationId: recordId, edits: [{ recordId, replace: { body: "x".repeat(220 * 1024) } }] });
  await sender.push();
  await sender.pull();
  await peer.pull();
  await f.a.commit({ operationId: "delete", edits: ids.map((recordId) => ({ recordId, deleted: true })) });
  await sender.push();
  await sender.pull();
  await peer.pull();
  expect(f.a.page(1).rows).toHaveLength(0);
  expect(f.b.page(1).rows).toHaveLength(0);
}, 30000);

test("a skipped creation never sends a later fragment as a new record", async () => {
  using f = await setup();
  const sender = await f.connect(f.a);
  const peer = await f.connect(f.b);
  await f.a.commit(seed);
  await sender.push();
  await sender.pull();
  await peer.pull();
  await f.b.commit({
    operationId: "parent",
    edits: [
      { recordId: "r", set: { "/title": "local" } },
      { recordId: "child", replace: { title: "child" } },
    ],
  });
  await f.b.commit({ operationId: "later", edits: [{ recordId: "child", set: { "/status": "modified" } }] });
  await f.a.commit({ operationId: "remote", edits: [{ recordId: "r", set: { "/title": "remote" } }] });
  await sender.push();
  await peer.pull();
  await peer.push();
  await peer.pull();
  expect(peer.replaced("parent").some((skip) => skip.recordId === "child" && skip.whole)).toBe(true);
  expect((await f.b.read("child")).exists).toBe(false);
  await expect(peer.push()).rejects.toThrow("missing base");
  expect(f.b.pending(10).map((operation) => operation.operationId)).toEqual(["later"]);
  await sender.pull();
  expect((await f.a.read("child")).exists).toBe(false);
});

test("a redundant save on an unconfirmed creation cannot become an independent empty record", async () => {
  using f = await setup();
  await f.a.commit(seed);
  for (const edit of [{ replace: { title: "first", status: "open" } }, { deleted: false }]) {
    await expect(f.a.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: "r", ...edit }] })).rejects.toThrow(
      "unconfirmed creation",
    );
  }
  expect(f.a.pending(5)).toHaveLength(1);
});

test("a skipped delete does not block a restore and unrelated changes", async () => {
  using f = await setup();
  const first = await f.connect(f.a),
    second = await f.connect(f.b);
  await f.a.commit(seed);
  await first.push();
  await first.pull();
  await second.pull();
  await f.b.commit({ operationId: "remove", edits: [{ recordId: "r", deleted: true }] });
  await f.b.commit({ operationId: "restore", edits: [{ recordId: "r", deleted: false }] });
  await f.b.commit({ operationId: "other", edits: [{ recordId: "separate", replace: { title: "ok" } }] });
  await f.a.commit({ operationId: "remote", edits: [{ recordId: "r", set: { "/title": "updated" } }] });
  await first.push();
  await second.pull();
  await second.push();
  await second.pull();
  await second.push();
  await second.pull();
  await first.pull();
  expect(f.b.pending(5)).toHaveLength(0);
  expect((await f.a.read("separate")).value).toEqual({ title: "ok" });
  expect(await f.b.read("r")).toEqual(await f.a.read("r"));
});
