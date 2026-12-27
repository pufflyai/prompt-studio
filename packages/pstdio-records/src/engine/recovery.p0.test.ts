import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bucketOf } from "../core/ids";
import { mergeText, textEdit } from "../core/text";
import { type Change, type OrderedBatch, pos, type Save } from "../core/types";
import { openStore, type Store } from "../store/store";
import { BUCKETS } from "../store/types";
import { LocalOrderer, Replica } from "./replica";

const schema = { "test/item": { text: ["/body"] }, "test/other": { text: ["/body"] } };
const roots: string[] = [];
const stores: Store[] = [];
const make = (device: string, dir?: string, foldThreshold?: number) => {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), "records-recovery-"));
    roots.push(dir);
  }
  const store = openStore({ dir, schema });
  stores.push(store);
  return new Replica({ store, device, schema, foldThreshold });
};
const buckets = Array.from({ length: BUCKETS }, (_, bucket) => bucket);
const pages = (replica: Replica) => buckets.flatMap((bucket) => replica.pageRecords(bucket));
const frame = (seq: number, device: string, counter: number, saves: Save[]) =>
  ({ seq, device, counter, saves }) satisfies OrderedBatch;
const remote = (seq: number, changes: Change[], base = 0) =>
  frame(seq, "B", seq, [{ id: `B:${seq}`, device: "B", base, changes, at: 0 }]);
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("repair cannot make a conditional save observe a skipped edit", async () => {
  const local = make("A");
  const peer = make("C");
  const initial = remote(1, [{ id: "item", kind: "test/item", set: { "/title": "first" } }]);
  const skipped = remote(2, [{ id: "item", kind: "test/item", set: { "/title": "unseen" } }], pos(1, 0));
  const later = remote(3, [{ id: "other", kind: "test/item", set: { "/value": 1 } }]);
  peer.applyBatches([initial, skipped, later]);
  local.applyBatches([initial]);
  local.store.commit({ meta: { joined: true, appliedSeq: 2, quarantined: [2] } });
  local.applyBatches([later]);
  const change = { id: "item", kind: "test/item", set: { "/title": "mine" } };
  const draft = local.save([change], { conditional: true });
  const explicit = local.save([{ ...change, pbase: { "/title": pos(3, 0) } }], {
    conditional: true,
    base: pos(3, 0),
  });
  expect(draft.base).toBe(pos(2, 0) - 1);
  expect(explicit.base).toBe(draft.base);
  expect(explicit.changes[0].pbase?.["/title"]).toBe(draft.base);
  local.adopt({
    buckets,
    records: pages(peer),
    upToSeq: 3,
    upToPos: pos(3, 0),
    epoch: 1,
    manifest: "complete",
    pages: {},
    devices: { B: 3 },
  });
  expect(local.meta().quarantined).toEqual([]);
  local.applyBatches([
    frame(
      4,
      "A",
      1,
      local.store.pending().map((entry) => entry.save),
    ),
  ]);
  expect((await local.outcome(draft.id))?.status).toBe("refused");
  expect((await local.outcome(explicit.id))?.status).toBe("refused");
  expect(local.store.get("item")?.val.title).toBe("unseen");
});

test("empty creates keep their author across separately ordered conditional deletes and restart", async () => {
  const a = make("A");
  const created = a.saveValue("empty", "test/item", {})!;
  const removed = a.save([{ id: "empty", kind: "test/item", del: true }], { conditional: true });
  a.applyBatches([frame(1, "A", 1, [created])]);
  await a.store.durable();
  const b = make("B");
  b.adopt({
    buckets,
    records: pages(a),
    upToSeq: 1,
    upToPos: pos(1, 0),
    epoch: 1,
    manifest: "created",
    pages: {},
    devices: { A: 1 },
  });
  const foreign = b.save([{ id: "empty", kind: "test/item", del: true }], { conditional: true, base: 0 });
  b.applyBatches([frame(2, "B", 1, [foreign])]);
  expect((await b.outcome(foreign.id))?.status).toBe("refused");
  const dir = a.store.opts.dir!;
  a.store.close();
  const restarted = make("A", dir);
  restarted.applyBatches([frame(2, "A", 2, [removed])]);
  expect(await restarted.outcome(removed.id)).toEqual({ status: "synced" });
  expect(restarted.store.get("empty")?.deleted).toBe(true);
});

test("empty canonical identity survives pending refusal, restart and zero-position rebuild", async () => {
  const r = make("A");
  r.adopt({
    buckets,
    records: [
      { id: "empty", kind: "test/item", val: {}, rev: 0, stamps: {}, deleted: false },
      {
        id: "other",
        kind: "test/item",
        val: { title: "newer" },
        rev: pos(1, 0),
        stamps: { "/title": [pos(1, 0), "B"] },
        deleted: false,
      },
    ],
    upToSeq: 1,
    upToPos: pos(1, 0),
    epoch: 1,
    manifest: "founded",
    pages: {},
    devices: { B: 1 },
  });
  const bucket = bucketOf("empty", BUCKETS);
  expect(r.pageRecords(bucket).find((row) => row.id === "empty")?.val).toEqual({});
  const draft = r.save(
    [
      { id: "empty", kind: "test/item", set: { "/draft": true } },
      { id: "other", kind: "test/item", set: { "/title": "stale" } },
    ],
    { conditional: true, base: 0 },
  );
  expect(r.pageRecords(bucket).find((row) => row.id === "empty")?.val).toEqual({});
  r.applyBatches([frame(2, "A", 1, [draft])]);
  expect((await r.outcome(draft.id))?.status).toBe("refused");
  expect(r.store.get("empty")?.vdeleted).toBe(false);
  expect(r.store.get("empty")?.val).toEqual({});
  const dir = r.store.opts.dir!;
  r.store.close();
  const restarted = make("A", dir);
  const other = make("C");
  other.adopt({
    buckets,
    records: pages(restarted).map((row) => ({
      ...row,
      rev: 0,
      stamps: Object.fromEntries(
        Object.entries(row.stamps).map(([path, stamp]) => [path, [0, stamp[1]] as [number, string]]),
      ),
    })),
    upToSeq: 0,
    upToPos: 0,
    epoch: 2,
    manifest: "rebuilt",
    pages: {},
    devices: {},
    refound: true,
  });
  other.save([{ id: "empty", kind: "test/item", set: { "/later": true } }]);
  expect(other.pageRecords(bucket).find((row) => row.id === "empty")?.val).toEqual({});
  await other.store.durable();
});

test("summarized delivery retains an unconfirmed draft after disconnect, compaction and restart", async () => {
  const a = make("A");
  const b = make("B");
  const initial = remote(1, [
    { id: "r", kind: "test/item", set: { "/title": "base" }, text: { "/body": textEdit(undefined, "base body", 7) } },
  ]);
  for (const replica of [a, b]) replica.applyBatches([initial]);
  const draft = a.save(
    [
      {
        id: "r",
        kind: "test/item",
        set: { "/title": "draft" },
        text: { "/body": textEdit(a.textState("r", "/body"), "draft body", 8) },
      },
    ],
    { conditional: true },
  );
  a.store.commit({ pendingAssign: { ids: [draft.id], counter: 1 }, meta: { counter: 1 } });
  b.applyBatches([
    remote(2, [{ id: "r", kind: "test/item", set: { "/title": "current" } }], pos(1, 0)),
    frame(3, "A", 1, [draft]),
  ]);
  await Promise.all([a.store.durable(), b.store.durable()]);
  const dir = a.store.opts.dir!;
  a.store.close();
  const restarted = make("A", dir);
  const waiting = restarted.outcome(draft.id);
  restarted.adopt({
    buckets,
    records: pages(b),
    upToSeq: 3,
    upToPos: pos(3, 0),
    epoch: 1,
    manifest: "compacted",
    pages: {},
    devices: b.meta().devices,
  });
  expect(await waiting).toBeUndefined();
  expect(restarted.pendingCount()).toBe(0);
  expect(restarted.store.get("r")?.val).toEqual({ title: "current", body: "base body" });
  const recovered = restarted.store.outcome(draft.id);
  expect(recovered?.status).toBe("unconfirmed");
  const recoveredSave = (recovered?.detail as { save: Save }).save;
  expect(recoveredSave.changes[0].set?.["/title"]).toBe("draft");
  expect(mergeText([recoveredSave.changes[0].text?.["/body"]]).text).toBe("draft body");
  restarted.store.close();
  const again = make("A", dir);
  expect(await again.outcome(draft.id)).toBeUndefined();
  expect(again.store.outcome(draft.id)).toEqual(recovered);
});

test("replacing text rejects missing and non-string values and clears through an empty string", async () => {
  const r = make("A");
  r.orderer = new LocalOrderer();
  r.saveValue("r", "test/item", { body: "hello" });
  expect(() => r.saveValue("r", "test/item", {})).toThrow(/empty string/);
  expect(() => r.saveValue("r", "test/item", { body: null })).toThrow(/string/);
  expect(r.store.get("r")?.val.body).toBe("hello");
  r.saveValue("r", "test/item", { body: "" });
  await r.store.durable();
  expect(r.store.get("r")?.val.body).toBe("");
});

test("one local group cannot introduce an absent id under two kinds", () => {
  const r = make("A");
  expect(() =>
    r.save([
      { id: "same", kind: "test/item", set: { "/x": 1 } },
      { id: "same", kind: "test/other", set: { "/x": 2 } },
    ]),
  ).toThrow(/kind/);
  expect(r.pendingCount()).toBe(0);
  expect(r.store.count()).toBe(0);
  expect(r.meta().saveN).toBe(0);
});

test("relay order resolves provisional kind collisions, preserves compatible pending text and advances", async () => {
  const a = make("A");
  const b = make("B");
  const c = make("C");
  const promotedKinds: string[][] = [];
  b.on((event) => {
    if (event.seq === 1) promotedKinds.push(event.kinds);
  });
  const first = a.save([
    { id: "same", kind: "test/item", set: { "/winner": true }, text: { "/body": textEdit(undefined, "alpha", 10) } },
  ]);
  const loser = b.save([
    { id: "same", kind: "test/other", set: { "/loser": true }, text: { "/body": textEdit(undefined, "beta", 11) } },
    { id: "lost-only", kind: "test/other", set: { "/also": "atomic" } },
  ]);
  for (const r of [a, b, c]) r.applyBatches([frame(1, "A", 1, [first])]);
  expect(b.store.get("same")?.kind).toBe("test/item");
  expect(b.pendingTextUpdates("same", "/body")).toEqual([]);
  expect(mergeText([b.textState("same", "/body")]).text).toBe("alpha");
  const compatibleB = b.save([
    { id: "same", kind: "test/item", text: { "/body": textEdit(b.textState("same", "/body"), "alpha|B", 12) } },
  ]);
  const compatibleC = c.save([
    {
      id: "same",
      kind: "test/item",
      set: { "/local": true },
      text: { "/body": textEdit(c.textState("same", "/body"), "alpha|C", 13) },
    },
  ]);
  for (const r of [a, b, c]) r.applyBatches([frame(2, "B", 1, [loser])]);
  expect((await b.outcome(loser.id))?.code).toBe("kind_conflict");
  expect(c.store.get("same")?.val.local).toBe(true);
  for (const r of [a, b, c]) r.applyBatches([frame(3, "B", 2, [compatibleB]), frame(4, "C", 1, [compatibleC])]);
  const tail = a.save([{ id: "later", kind: "test/item", set: { "/progress": true } }]);
  for (const r of [a, b, c]) r.applyBatches([frame(5, "A", 2, [tail])]);
  await Promise.all([a.store.durable(), b.store.durable(), c.store.durable()]);
  expect(promotedKinds[0]).toEqual(expect.arrayContaining(["test/item", "test/other"]));
  for (const r of [a, b, c]) {
    expect(r.store.get("same")?.val).toEqual(a.store.get("same")?.val);
    expect(r.store.get("same")?.val.body).not.toContain("beta");
    expect(r.store.get("same")?.val.body).toContain("B");
    expect(r.store.get("same")?.val.body).toContain("C");
    expect(r.store.get("lost-only")?.vdeleted ?? true).toBe(true);
    expect(r.store.get("later")?.val.progress).toBe(true);
    expect(r.meta().appliedSeq).toBe(5);
  }
});

for (const foldThreshold of [undefined, 1]) {
  for (const conditionalLater of [false, true]) {
    test(`later authored text survives a refused predecessor; fold=${foldThreshold}, conditional=${conditionalLater}`, async () => {
      let a = make("A", undefined, foldThreshold);
      const b = make("B");
      const initial = remote(1, [
        {
          id: "r",
          kind: "test/item",
          set: { "/plain": 0, "/guard": 0 },
          text: { "/body": textEdit(undefined, "hello", 20) },
        },
      ]);
      for (const r of [a, b]) r.applyBatches([initial]);
      const first = a.save(
        [
          {
            id: "r",
            kind: "test/item",
            set: { "/plain": 1 },
            text: { "/body": textEdit(a.textState("r", "/body"), "helloX", 21) },
          },
        ],
        { conditional: true },
      );
      await a.store.durable();
      const dir = a.store.opts.dir!;
      a.store.close();
      a = make("A", dir, foldThreshold);
      const later = a.save(
        [
          {
            id: "r",
            kind: "test/item",
            ...(conditionalLater ? { set: { "/guard": 1 } } : {}),
            text: { "/body": textEdit(a.textState("r", "/body"), "helloXY", 22) },
          },
        ],
        { conditional: conditionalLater },
      );
      const conflict = remote(2, [{ id: "r", kind: "test/item", set: { "/plain": 9, "/guard": 9 } }], pos(1, 0));
      const accepted = frame(
        3,
        "A",
        1,
        a.store.pending().map((entry) => entry.save),
      );
      for (const r of [a, b]) r.applyBatches([conflict, accepted]);
      expect((await a.outcome(first.id))?.status).toBe("refused");
      expect((await a.outcome(later.id))?.status).toBe(conditionalLater ? "refused" : "synced");
      expect(a.store.get("r")?.val).toEqual({ plain: 9, guard: 9, body: conditionalLater ? "hello" : "helloXY" });
      expect(b.store.get("r")?.val).toEqual(a.store.get("r")?.val);
      if (conditionalLater) {
        const recovered = a.store.outcome(later.id)?.detail as { save: Save };
        expect(mergeText([recovered.save.changes[0].text?.["/body"]]).text).toBe("helloXY");
      }
    });
  }
}

test("returning peers keep their copy on text ancestry, local-only or pending identity conflicts", async () => {
  const local = make("A");
  local.orderer = new LocalOrderer();
  local.online = true;
  local.saveValue("document", "test/item", { body: "same" });
  local.online = false;
  local.orderer = null;
  local.saveValue("document", "test/item", { body: "my edit" });
  local.saveValue("new", "test/item", { title: "only here" });
  local.store.commit({ meta: { legacy: { state: "converted" } } });
  const base = pages(local).map((row) => ({ ...row, rev: 0 }));
  const state = { buckets, refound: true, upToSeq: 0, upToPos: 0, epoch: 1, manifest: "peer", pages: {}, devices: {} };
  const unrelated = mergeText([textEdit(undefined, "same")]).state;
  for (const records of [[], [{ ...base[0], texts: { "/body": unrelated } }], [...base, { ...base[0], id: "new" }]]) {
    expect(local.tryAdoptConvertedPeer({ ...state, records })).toBe(false);
    expect(local.meta().legacy).toEqual({ state: "converted" });
    expect(local.pendingCount()).toBe(2);
    expect(local.store.get("document")?.val.body).toBe("my edit");
  }
  const compacted = { ...state, records: base, upToSeq: 1, upToPos: pos(1, 0), devices: { B: 1 } };
  for (const candidate of [
    { ...compacted, epoch: 2 },
    { ...compacted, devices: { A: 1 } },
    { ...compacted, upToPos: pos(2, 0) },
    { ...compacted, records: [{ ...base[0], rev: pos(2, 0) }] },
    { ...compacted, records: [{ ...base[0], val: { body: "changed" } }] },
  ]) {
    expect(local.tryAdoptConvertedPeer(candidate)).toBe(false);
    expect(local.pendingCount()).toBe(2);
  }
  const additional = { ...base[0], id: "extra" };
  const tombstone = { ...base[0], id: "retired", deleted: true, val: {}, texts: {} };
  expect(local.tryAdoptConvertedPeer({ ...state, records: [...base, additional, tombstone] })).toBe(true);
  await local.store.durable();
  const dir = local.store.opts.dir!;
  local.store.close();
  const reopened = make("A", dir);
  expect(reopened.meta()).toMatchObject({ joined: true, legacy: null, manifest: "peer" });
  expect(reopened.store.get("document")?.val.body).toBe("my edit");
  expect(reopened.store.get("extra")?.val.body).toBe("same");
  expect(reopened.store.get("retired")?.deleted).toBe(true);
  expect(reopened.store.pending().map((entry) => entry.save.base)).toEqual([0, 0]);
});

test("a compacted creation without a final receipt retains its original converted text draft", async () => {
  const local = make("A");
  local.store.commit({ meta: { legacy: { state: "converted", foundingStateId: "foundation" } } });
  const admission = { fingerprint: "create-note" };
  const draft = local.save([{ id: "note", kind: "test/item", text: { "/body": textEdit(undefined, "only here") } }], {
    id: "create-note",
    admission,
  });
  const peer = {
    buckets,
    records: [],
    refound: true,
    epoch: 1,
    manifest: "peer",
    baseStateId: "foundation",
    upToSeq: 1,
    upToPos: pos(1, 0),
    pages: {},
    devices: { B: 1 },
  };
  expect(local.tryAdoptConvertedPeer(peer)).toBe(true);
  local.store.commit({ pendingAssign: { ids: [draft.id], counter: 1 } });
  await local.store.durable();
  const dir = local.store.opts.dir!;
  local.store.close();
  const restarted = make("A", dir);
  restarted.adopt({
    ...peer,
    refound: false,
    manifest: "compacted",
    upToSeq: 2,
    upToPos: pos(2, 0),
    devices: { A: 1, B: 1 },
  });
  await restarted.store.durable();
  expect(restarted.pendingCount()).toBe(0);
  expect(await restarted.outcome(draft.id)).toBeUndefined();
  expect(restarted.store.outcome(draft.id)?.detail).toEqual({ status: "unconfirmed", admission, save: draft });
});

test("returning local-only items join once, recover conflicts outside SQLite and never overwrite a later creation", async () => {
  const local = make("A");
  local.orderer = new LocalOrderer();
  local.online = true;
  const body = "日".repeat(400_000);
  local.saveValue("different", "test/item", { body });
  local.saveValue("absent", "test/item", { title: "added" });
  local.saveValue("raced", "test/item", { title: "mine", body: "local typing" });
  local.online = false;
  local.orderer = null;
  local.store.commit({ meta: { legacy: { state: "converted", localOnlyKinds: ["test/item"] } } });
  const peer = make("B");
  peer.orderer = new LocalOrderer();
  peer.online = true;
  peer.saveValue("different", "test/item", { body: "theirs" });
  const records = pages(peer).map((row) => ({
    ...row,
    rev: 0,
    stamps: { "/body": [0, "legacy"] as [number, string] },
  }));
  expect(
    local.tryAdoptConvertedPeer({
      buckets,
      refound: true,
      upToSeq: 0,
      upToPos: 0,
      epoch: 1,
      manifest: "peer",
      pages: {},
      devices: {},
      records,
    }),
  ).toBe(true);
  await local.store.durable();
  expect(local.store.get("different")?.val.body).toBe("theirs");
  expect(local.pendingCount()).toBe(2);
  const queued = local.store.pending().map(({ save }) => save);
  const winningText = textEdit(undefined, "remote typing");
  local.applyBatches([
    remote(1, [{ id: "raced", kind: "test/item", set: { "/other": "winner" }, text: { "/body": winningText } }]),
  ]);
  expect(local.store.get("raced")?.val.body).toBe("remote typing");
  expect(mergeText([local.textState("raced", "/body")]).text).toBe("remote typing");
  local.applyBatches([frame(2, "A", 1, queued)]);
  await local.store.durable();
  local.store.checkpoint();
  const dir = local.store.opts.dir!;
  local.store.close();
  const reopened = make("A", dir);
  expect(reopened.pendingCount()).toBe(0);
  expect(reopened.store.get("raced")?.val).toEqual({ other: "winner", body: "remote typing" });
  expect(reopened.store.get("absent")?.val).toEqual({ title: "added" });
  expect(reopened.store.recoveryIds()).toEqual(["different", "raced"]);
  expect(reopened.store.recoveryIds("different")).toEqual(["raced"]);
  expect(reopened.store.recoveredItem("different")?.val.body === body).toBe(true);
  expect(reopened.store.recoveredItem("raced")?.val).toEqual({ title: "mine", body: "local typing" });
  expect(reopened.store.idx.db.query("SELECT count(*) AS n FROM outcomes").get()).toEqual({ n: 0 });
  reopened.store.discardRecoveredItem("different");
  await reopened.store.durable();
  reopened.store.checkpoint();
  expect(reopened.store.recoveryIds()).toEqual(["raced"]);
  expect(reopened.store.recoveredItem("different")).toBeUndefined();
});

test("returning imported bases keep safe fields and retain conflicting paths through restart and delivery", async () => {
  const local = make("A", undefined, 1);
  const kind = "test/item";
  const original = mergeText([textEdit(undefined, "same", 31)]).state;
  const item = {
    id: "doc",
    kind,
    rev: 0,
    deleted: false,
    val: { body: "same", title: "old", parent: { key: "before" } },
    stamps: {
      "/body": [0, "legacy"] as [number, string],
      "/title": [0, "legacy"] as [number, string],
      "/parent/key": [0, "legacy"] as [number, string],
    },
    texts: { "/body": original },
  };
  local.store.commit({ puts: [{ ...item, canon: null, vdeleted: false }], meta: { legacy: { state: "converted" } } });
  const edited = local.save(
    [
      {
        id: "doc",
        kind,
        set: { "/title": "my title", "/safe": true, "/parent/new": 1 },
        text: { "/body": textEdit(original, "my edit", 32) },
      },
    ],
    { id: "original", admission: { fingerprint: "request" } },
  );
  const conditional = local.save(
    [
      { id: "doc", kind, unset: ["/title"] },
      { id: "other", kind, set: { "/title": "must not apply" } },
    ],
    { conditional: true },
  );
  const dropped = local.save([{ id: "doc", kind, set: { "/title": "latest" } }]);
  const peer = {
    ...item,
    val: { body: "same", title: "peer", parent: "replaced" },
    texts: { "/body": mergeText([textEdit(undefined, "same", 33)]).state },
  };
  const waiting = local.outcome(conditional.id);
  expect(
    local.tryAdoptConvertedPeer({
      buckets,
      refound: true,
      upToSeq: 0,
      upToPos: 0,
      epoch: 1,
      manifest: "peer",
      pages: {},
      devices: {},
      records: [peer],
    }),
  ).toBe(true);
  await local.store.durable();
  expect(await waiting).toMatchObject({ status: "refused", conflicts: [{ id: "doc", path: "/title" }] });
  expect(await local.outcome(dropped.id)).toMatchObject({ status: "synced", dropped: [{ id: "doc", path: "/title" }] });
  expect(local.store.get("other")).toBeUndefined();
  expect(local.store.get("doc")?.val).toEqual({ ...peer.val, safe: true });
  const dir = local.store.opts.dir!;
  local.store.close();
  const next = make("A", dir);
  const queued = next.store.pending().map(({ save }) => save);
  expect(queued).toHaveLength(1);
  expect(queued[0].changes).toEqual([{ id: "doc", kind, set: { "/safe": true } }]);
  expect(next.admission(edited.id)).toEqual({ fingerprint: "request" });
  next.applyBatches([frame(1, "A", 1, queued)]);
  await next.store.durable();
  const outcome = await next.outcome(edited.id);
  expect(outcome?.dropped?.map((row) => row.path).sort()).toEqual(["/body", "/parent/new", "/title"]);
  next.store.checkpoint();
  next.store.close();
  const final = make("A", dir);
  expect((await final.outcome(edited.id))?.dropped).toEqual(outcome?.dropped);
  const recovery = final.store.outcome(edited.id)!.detail as { save: Save };
  expect(recovery.save).toEqual(edited);
  expect(mergeText([recovery.save.changes[0].text?.["/body"]]).text).toBe("my edit");
  expect(final.store.get("doc")?.val).toEqual({ ...peer.val, safe: true });
});

for (const mode of ["plain", "empty text", "conditional text", "collaborative text"]) {
  test(`converted adoption preserves multi-record conflict outcomes for ${mode} saves`, async () => {
    const local = make("A");
    const kind = "test/item";
    const original = mergeText([textEdit(undefined, "shared", 41)]).state;
    const item = {
      id: "doc",
      kind,
      rev: 0,
      deleted: false,
      val: { title: "before", body: "shared" },
      stamps: { "/title": [0, "legacy"] as [number, string], "/body": [0, "legacy"] as [number, string] },
      texts: { "/body": original },
    };
    local.store.commit({ puts: [{ ...item, canon: null, vdeleted: false }], meta: { legacy: { state: "converted" } } });
    const edit: Change = { id: item.id, kind, set: { "/title": "local" } };
    if (mode === "empty text") edit.text = {};
    if (mode === "conditional text" || mode === "collaborative text")
      edit.text = { "/body": textEdit(original, "shared local", 42) };
    const group = local.save([edit, { id: "linked", kind, set: { "/doc": item.id } }], {
      conditional: mode === "conditional text",
    });
    const peer = { ...item, val: { ...item.val, title: "peer" } };
    expect(
      local.tryAdoptConvertedPeer({
        buckets,
        refound: true,
        upToSeq: 0,
        upToPos: 0,
        epoch: 1,
        manifest: "peer",
        pages: {},
        devices: {},
        records: [peer],
      }),
    ).toBe(true);
    const partial = mode === "collaborative text";
    expect(local.pendingCount()).toBe(partial ? 1 : 0);
    await local.store.durable();
    const dir = local.store.opts.dir!;
    local.store.close();
    const reopened = make("A", dir);
    const conflicts = [{ id: item.id, path: "/title" }];
    if (partial) {
      reopened.applyBatches([
        frame(
          1,
          "A",
          1,
          reopened.store.pending().map(({ save }) => save),
        ),
      ]);
      expect(await reopened.outcome(group.id)).toMatchObject({ status: "synced", dropped: conflicts });
      expect(reopened.store.get("linked")?.val).toEqual({ doc: item.id });
      expect(reopened.store.get(item.id)?.val).toEqual({ title: "peer", body: "shared local" });
    } else {
      expect(await reopened.outcome(group.id)).toMatchObject({ status: "refused", conflicts });
      expect(reopened.store.get("linked")).toBeUndefined();
      expect(reopened.store.get(item.id)?.val).toEqual(peer.val);
    }
    expect(reopened.store.outcome(group.id)?.detail).toMatchObject({ save: group });
  });
}

test("returning text merges only with a peer graph that includes the imported document history", async () => {
  const local = make("A");
  const kind = "test/item";
  const original = mergeText([textEdit(undefined, "shared", 41)]).state;
  const item = {
    id: "doc",
    kind,
    rev: 0,
    deleted: false,
    val: { body: "shared" },
    stamps: { "/body": [0, "legacy"] as [number, string] },
    texts: { "/body": original },
  };
  local.store.commit({ puts: [{ ...item, canon: null, vdeleted: false }], meta: { legacy: { state: "converted" } } });
  local.saveValue("doc", kind, { body: "shared local" });
  const remoteState = mergeText([original, textEdit(original, "remote shared", 42)]);
  const peer = { ...item, val: { body: remoteState.text }, texts: { "/body": remoteState.state } };
  expect(
    local.tryAdoptConvertedPeer({
      buckets,
      refound: true,
      upToSeq: 0,
      upToPos: 0,
      epoch: 1,
      manifest: "peer",
      pages: {},
      devices: {},
      records: [peer],
    }),
  ).toBe(true);
  local.applyBatches([
    frame(
      1,
      "A",
      1,
      local.store.pending().map(({ save }) => save),
    ),
  ]);
  await local.store.durable();
  expect(local.store.get("doc")?.val.body).toBe("remote shared local");
});

for (const compacted of [true, false])
  test(`adopting a new epoch preserves conditional atomicity with a ${compacted ? "compacted" : "tail"} conflict`, async () => {
    const local = make("A");
    local.store.commit({ meta: { joined: true, epoch: 1 } });
    const group = local.save(
      [
        { id: "x", kind: "test/item", set: { "/name": "mine" } },
        { id: "y", kind: "test/item", set: { "/published": true } },
      ],
      { conditional: true },
    );
    local.adopt({
      buckets,
      records: compacted
        ? [
            {
              id: "x",
              kind: "test/item",
              val: { name: "clash" },
              rev: pos(1, 0),
              stamps: { "/name": [pos(1, 0), "B"] },
              deleted: false,
            },
          ]
        : [],
      upToSeq: compacted ? 1 : 0,
      upToPos: compacted ? pos(1, 0) : 0,
      epoch: 2,
      manifest: "new",
      pages: {},
      devices: compacted ? { B: 1 } : {},
      refound: true,
    });
    local.applyBatches([
      ...(compacted ? [] : [remote(1, [{ id: "x", kind: "test/item", set: { "/name": "clash" } }])]),
      frame(
        2,
        "A",
        1,
        local.store.pending().map(({ save }) => save),
      ),
    ]);
    expect((await local.outcome(group.id))?.status).toBe("refused");
    expect(local.store.get("y")?.vdeleted ?? true).toBe(true);
  });

for (const withText of [false, true]) {
  test(`a conflict in a multi-record save ${withText ? "preserves collaborative text" : "blocks every plain edit"}`, async () => {
    const local = make("A");
    const save = local.save([
      { id: "x", kind: "test/item", set: { "/name": "mine" } },
      {
        id: "y",
        kind: "test/item",
        set: { "/published": true },
        ...(withText && { text: { "/body": textEdit(undefined, "local", 12) } }),
      },
    ]);
    local.applyBatches([
      remote(1, [{ id: "x", kind: "test/item", set: { "/name": "clash" } }]),
      frame(2, "A", 1, [save]),
    ]);
    expect((await local.outcome(save.id))?.status).toBe(withText ? "synced" : "refused");
    expect(local.store.get("x")?.val.name).toBe("clash");
    if (withText) expect(local.store.get("y")?.val.body).toBe("local");
    else expect(local.store.get("y")?.vdeleted ?? true).toBe(true);
  });
}
