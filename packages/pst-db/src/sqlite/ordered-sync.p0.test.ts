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
