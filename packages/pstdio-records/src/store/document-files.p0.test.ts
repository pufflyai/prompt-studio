import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bucketOf } from "../core/ids";
import { storageLimits } from "../core/limits";
import { textEdit } from "../core/text";
import type { Schema } from "../core/types";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore, type Store } from "./store";
import { BUCKETS } from "./types";

const kind = "test/document";
const schema = { [kind]: { text: ["/body", "/nested/a~1b"], indexes: [["title"]] } };
const roots: string[] = [];
const stores: Store[] = [];
const open = (dir = mkdtempSync(join(tmpdir(), "record-docs-")), declarations: Schema = schema) => {
  roots.push(dir);
  const store = openStore({ dir, schema: declarations });
  stores.push(store);
  return new Replica({ store, device: "a", schema: declarations });
};
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of new Set(roots.splice(0))) rmSync(dir, { recursive: true, force: true });
});

test("large drafts, canonical documents and their edit state survive restart outside SQLite", async () => {
  const author = open();
  const body = "日".repeat(1_500_000);
  const first = { title: "seed", body, nested: { "a/b": "second field" } };
  author.orderer = new LocalOrderer();
  const initial = author.saveValue("id", kind, first)!;
  await author.store.durable();
  author.orderer = null;
  const draft = { ...first, body: `${body}!` };
  const save = author.saveValue("id", kind, draft)!;
  await author.store.durable();
  const db = author.store.idx.db;
  const row = db.query("SELECT val, canon, length(texts) AS bytes FROM items").get() as {
    val: string;
    canon: string;
    bytes: number;
  };
  expect(row.val.length + row.canon.length + row.bytes).toBeLessThan(1024);
  expect(db.query("SELECT length(save)<1024 AS small FROM pending").get()).toEqual({ small: 1 });
  author.store.close();
  const restarted = open(roots[0]);
  expect(restarted.store.get("id")?.canon).toEqual(first);
  expect(restarted.store.pending()[0].save).toEqual(save);
  expect(restarted.store.query({ kind, orderBy: "title", limit: 1 }).rows[0].val).toEqual(draft);
  expect(restarted.store.valueBytes({ kind }, "body")).toBe(Buffer.byteLength(JSON.stringify(draft.body)));
  restarted.applyBatches([{ device: "a", counter: 2, seq: 2, saves: [save] }]);
  await restarted.store.durable();
  const bucket = bucketOf("id", BUCKETS);
  const records = restarted.pageRecords(bucket);
  expect(records[0].val).toEqual(draft);
  const peer = open(undefined, {});
  peer.applyBatches([{ device: "a", counter: 1, seq: 1, saves: [initial] }]);
  expect(peer.store.get("id")?.val).toEqual(first);
  peer.adopt({
    buckets: [bucket],
    records,
    upToSeq: 2,
    upToPos: records[0].rev,
    epoch: 0,
    manifest: "peer",
    pages: {},
    devices: { a: 2 },
  });
  expect(peer.store.get("id")?.val).toEqual(draft);
  expect(peer.textState("id", "/body")).toBe(restarted.textState("id", "/body"));
});

test("retained text state cannot exempt oversized plain replacements from the JSON budget", async () => {
  const r = open();
  const update = textEdit(undefined, "hello");
  const save = { id: "b:1", device: "b", base: 0, at: 1, changes: [{ id: "id", kind, text: { "/body": update } }] };
  r.applyBatches([{ seq: 1, device: "b", counter: 1, saves: [save] }]);
  const replacement = {
    ...save,
    id: "b:2",
    changes: [{ id: "id", kind, set: { "/body": "x".repeat(storageLimits.recordBytes) } }],
  };
  r.applyBatches([{ seq: 2, device: "b", counter: 2, saves: [replacement] }]);
  expect(r.store.get("id")?.val.body).toBe("hello");
  expect(() => r.saveValue("id", kind, { body: "hello", extra: "x".repeat(storageLimits.recordBytes) })).toThrow(
    "Storage record",
  );
});

test("checkpoint removes abandoned text files, keeps committed ones and detects damaged content", async () => {
  const r = open();
  r.orderer = new LocalOrderer();
  r.saveValue("id", kind, { body: "do not drop" });
  await r.store.durable();
  const root = `${r.store.path}.documents`;
  const original = readdirSync(root);
  expect(original).toHaveLength(1);
  expect(() =>
    r.store.plan("commit", () => ({
      batch: {
        puts: [
          { ...r.store.get("id")!, val: { body: "uncommitted" } },
          { ...r.store.get("id")!, kind: "other/kind" },
        ],
      },
      value: undefined,
    })),
  ).toThrow("Record kind");
  r.store.checkpoint();
  expect(readdirSync(root)).toEqual(original);
  expect(r.store.get("id")?.val.body).toBe("do not drop");
  writeFileSync(join(root, original[0]), "damaged");
  expect(() => r.store.get("id")).toThrow(/document/i);
});

test("querying a collaborative field uses the visible value while metadata keeps its index", async () => {
  const r = open();
  r.orderer = new LocalOrderer();
  r.saveValue("a", kind, { body: "Z", title: "A" });
  r.saveValue("b", kind, { body: "A", title: "B" });
  await r.store.durable();
  const first = r.store.query({ kind, orderBy: "body", limit: 1 });
  expect(first.rows.map((row) => row.id)).toEqual(["b"]);
  expect(r.store.query({ kind, orderBy: "body", limit: 1, after: first.next! }).rows.map((row) => row.id)).toEqual([
    "a",
  ]);
  expect(r.store.countMatching({ kind, where: { body: "Z" } })).toBe(1);
  expect(r.store.countMatching({ kind, groupBy: "body" })).toEqual({ Z: 1, A: 1 });
  expect(r.store.idx.explain({ kind, orderBy: "title", limit: 10 }).join(" ")).toContain("ixk_");
});

test("checkpoint retains the only recoverable copy of a refused edit after removing the pending save", async () => {
  const r = open();
  const save = r.save(
    [{ id: "id", kind, set: { "/title": "first" }, text: { "/body": textEdit(undefined, "draft") } }],
    { conditional: true },
  );
  r.store.checkpoint();
  expect(r.store.pending()[0].save).toEqual(save);
  r.applyBatches([
    {
      device: "b",
      seq: 1,
      counter: 1,
      saves: [{ device: "b", id: "b:1", base: 0, at: 1, changes: [{ id: "id", kind, set: { "/title": "changed" } }] }],
    },
    { device: "a", seq: 2, counter: 1, saves: [save] },
  ]);
  r.store.checkpoint();
  expect(r.store.pending()).toEqual([]);
  expect(r.store.outcome(save.id)?.status).toBe("refused");
  expect([...r.store.retainedAssetDrafts()]).toEqual([save]);
  r.store.close();
  const next = open(roots[0]);
  expect(next.store.outcome(save.id)?.detail).toMatchObject({ save });
  expect(next.store.get("id")?.val).toEqual({ title: "changed" });
});

test("a missing document blocks reads and never commits a new value in its place", async () => {
  const r = open();
  r.orderer = new LocalOrderer();
  r.saveValue("one", kind, { title: "before", body: "hello" });
  await r.store.durable();
  const dir = `${r.store.path}.documents`;
  rmSync(join(dir, readdirSync(dir)[0]));
  expect(() => r.store.query({ kind, limit: 10 })).toThrow();
  expect(() => r.saveValue("one", kind, { title: "after", body: "" })).toThrow();
  expect(r.store.meta().saveN).toBe(1);
});

test("a killed writer leaves the previous document and draft intact until their replacement commits", async () => {
  const author = open();
  const first = author.saveValue("id", kind, { body: "saved draft" })!;
  const dir = roots[0];
  author.store.close();
  const module = new URL("../index.ts", import.meta.url).href;
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `
    import {openStore,Replica} from ${JSON.stringify(module)};
    const store = openStore({dir:${JSON.stringify(dir)},schema:{}});
    const author = new Replica({store,device:"a",schema:store.schema});
    author.saveValue("id",${JSON.stringify(kind)},{body:"interrupted edit"});
    console.log("before commit");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);
  `,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  try {
    const reader = child.stdout.getReader();
    const line = await reader.read();
    reader.releaseLock();
    expect(new TextDecoder().decode(line.value)).toContain("before commit");
  } finally {
    child.kill("SIGKILL");
    await child.exited;
  }
  const recovered = open(dir);
  recovered.store.checkpoint();
  expect(recovered.store.get("id")?.val.body).toBe("saved draft");
  expect(recovered.store.pending().map((entry) => entry.save)).toEqual([first]);
});

test("former text fields become seekable metadata without losing unindexed documents", async () => {
  const author = open();
  author.orderer = new LocalOrderer();
  const values = { body: "Zulu", nested: { "a/b": "kept outside" } };
  author.saveValue("a", kind, values);
  author.saveValue("b", kind, { body: "Alpha" });
  await author.store.durable();
  const indexed = { [kind]: { indexes: [["body"]] } };
  const query = { kind, orderBy: "/body", limit: 1 };
  const check = (r: Replica) => {
    expect(r.store.get("a")?.val.body).toBe("Zulu");
    expect(r.store.query({ kind, where: { body: "Zulu" }, limit: 2 }).rows.map((row) => row.id)).toEqual(["a"]);
    const first = r.store.query(query);
    expect(first.rows.map((row) => row.id)).toEqual(["b"]);
    expect(r.store.query({ ...query, after: first.next! }).rows.map((row) => row.id)).toEqual(["a"]);
    expect(r.store.countMatching({ kind, groupBy: "body" })).toEqual({ Alpha: 1, Zulu: 1 });
    expect(r.store.idx.explain(query).join(" ")).toContain("ixk_");
    expect(r.store.idx.db.query("SELECT val FROM items WHERE id='a'").get()).toEqual({
      val: expect.not.stringContaining("kept outside"),
    });
  };
  author.store.registerKinds(indexed);
  check(author);
  author.save([{ id: "a", kind, set: { "/title": "updated" } }]);
  await author.store.durable();
  check(author);
  author.store.close();
  const restarted = open(roots[0], indexed);
  check(restarted);
  restarted.store.registerKinds({ [kind]: { indexes: [["/nested/a~1b"]] } });
  expect(restarted.store.countMatching({ kind, where: { "nested.a/b": "kept outside" } })).toBe(1);
  expect(
    restarted.store.idx.db.query("SELECT json_extract(val, '$.body') AS body FROM items WHERE id='a'").get(),
  ).toEqual({ body: "" });
  expect(restarted.store.get("a")?.val).toMatchObject(values);
});

test("failed metadata promotion leaves the previous declaration and index intact", async () => {
  const author = open();
  author.orderer = new LocalOrderer();
  author.saveValue("a", kind, { title: "before", body: "required" });
  await author.store.durable();
  const root = `${author.store.path}.documents`;
  writeFileSync(join(root, readdirSync(root)[0]), "damaged");
  expect(() => author.store.registerKinds({ [kind]: { indexes: [["body"]] } })).toThrow();
  expect(author.store.kinds()).toEqual(schema);
  expect(author.store.idx.explain({ kind, orderBy: "title", limit: 1 }).join(" ")).toContain("ixk_");
});
