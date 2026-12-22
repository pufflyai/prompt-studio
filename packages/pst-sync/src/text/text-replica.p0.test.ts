import { expect, test } from "bun:test";
import * as Y from "yjs";
import { seedTextDocument } from "./text-document-seed";
import { createTextReplica } from "./text-replica";

const family = { body: "family", mac: "sig" };
const exposure = { body: "view", mac: "sig" };
const snapshot = (document: Y.Doc, seedId = "first") => ({
  state: Y.encodeStateAsUpdate(document),
  seedId,
  sourceSeedId: seedId,
});
const read = (state: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  const text = doc.getText("content").toString();
  doc.destroy();
  return text;
};

test("local frames retain a received baseline and acknowledge only their captured batch", () => {
  const host = new Y.Doc();
  host.getText("content").insert(0, "first");
  const replica = createTextReplica(snapshot(host));
  replica.document.getText("content").insert(5, " local");
  const captured = replica.capture();
  expect(read(replica.receivedState())).toBe("first");
  replica.document.getText("content").insert(11, " later");
  Y.applyUpdate(host, captured.update!);
  replica.acknowledge(captured.count, snapshot(host));
  expect(replica.pending()).toBe(true);
  expect(read(replica.receivedState())).toBe("first local");
  expect(replica.document.getText("content").toString()).toBe("first local later");
  const next = replica.capture();
  Y.applyUpdate(host, next.update!);
  replica.acknowledge(next.count, snapshot(host));
  expect(replica.pending()).toBe(false);
  replica.dispose();
  host.destroy();
});

test("peer changes merge with local frames without entering the local outbox", () => {
  const host = new Y.Doc();
  host.getText("content").insert(0, "first\nlast");
  const replica = createTextReplica(snapshot(host));
  replica.document.getText("content").insert(0, "LOCAL ");
  const count = replica.capture().count;
  host.getText("content").insert(host.getText("content").length, " PEER");
  expect(replica.receive(snapshot(host))).toBe(true);
  expect(replica.capture().count).toBe(count);
  expect(replica.document.getText("content").toString()).toBe("LOCAL first\nlast PEER");
  expect(read(replica.receivedState())).toBe("first\nlast PEER");
  replica.dispose();
  host.destroy();
});

test("an adopted root cannot replace the rendering replica while local frames remain", () => {
  const first = new Y.Doc();
  first.getText("content").insert(0, "first");
  const canonical = new Y.Doc();
  canonical.getText("content").insert(0, "canonical");
  const replica = createTextReplica(snapshot(first));
  replica.document.getText("content").insert(5, " local");
  expect(replica.receive(snapshot(canonical, "second"))).toBe(false);
  expect(replica.document.getText("content").toString()).toBe("first local");
  expect(read(replica.receivedState())).toBe("first");
  expect(replica.pending()).toBe(true);
  replica.dispose();
  first.destroy();
  canonical.destroy();
});

test("an old-root acknowledgement advances the source baseline needed by a later frame", () => {
  const host = new Y.Doc();
  host.getText("content").insert(0, "first");
  const replica = createTextReplica(snapshot(host));
  replica.document.getText("content").insert(0, "PREFIX ");
  const first = replica.capture();
  Y.applyUpdate(host, first.update!);
  replica.document.getText("content").insert(3, "LATE");
  const canonical = new Y.Doc();
  canonical.getText("content").insert(0, "PREFIX first");
  const acknowledgement = {
    ...snapshot(canonical, "second"),
    sourceSeedId: "first",
    sourceState: Y.encodeStateAsUpdate(host),
  };
  replica.acknowledge(first.count, acknowledgement);
  const retry = new Y.Doc();
  Y.applyUpdate(retry, replica.receivedState());
  Y.applyUpdate(retry, replica.capture().update!);
  expect(retry.store.pendingStructs).toBeNull();
  expect(retry.getText("content").toString()).toBe("PRELATEFIX first");
  replica.dispose();
  retry.destroy();
  host.destroy();
  canonical.destroy();
});

test("Records keeps the admitted writer and exact in-flight frame until the matching acknowledgement", () => {
  const host = new Y.Doc({ gc: false });
  host.getText("t").insert(0, "body");
  const recordEditor = { family, exposure, writerId: 2 ** 46 + 17, resume: "first" };
  const joined = { ...snapshot(host), recordEditor };
  const replica = createTextReplica(joined);
  try {
    expect(replica.text.toString()).toBe("body");
    replica.text.insert(4, "A");
    const batch = replica.capture();
    expect(Y.decodeUpdate(batch.update!).structs[0]?.id.client).toBe(recordEditor.writerId);
    Y.applyUpdate(host, batch.update!);
    replica.text.insert(5, "B");
    const receipt = { ...snapshot(host), recordEditor: { ...recordEditor, resume: "next" } };
    replica.receive(receipt);
    expect(replica.resume()).toBe("first");
    expect(replica.capture()).toEqual(batch);
    expect(() => replica.acknowledge(batch.count, snapshot(host))).toThrow();
    expect(() => replica.receive({ ...joined, recordEditor: { ...recordEditor, writerId: 2 ** 40 } })).toThrow();
    expect(replica.capture()).toEqual(batch);
    replica.acknowledge(batch.count, receipt);
    expect(replica.resume()).toBe("next");
    expect(replica.capture().count).toBe(1);
    Y.applyUpdate(host, replica.capture().update!);
    expect(host.getText("t").toString()).toBe("bodyAB");
  } finally {
    replica.dispose();
    host.destroy();
  }
});

test("Records refuses a legacy graph or a writer outside its reserved range", () => {
  const host = new Y.Doc();
  const recordEditor = { family, exposure, writerId: 23, resume: "first" };
  expect(() => createTextReplica({ ...snapshot(host), recordEditor })).toThrow();
  host.getText("content").insert(0, "legacy");
  expect(() =>
    createTextReplica({ ...snapshot(host), recordEditor: { ...recordEditor, writerId: 2 ** 44 } }),
  ).toThrow();
  host.destroy();
});

test("Records freezes draft parents separately from later typing and ignores older peer views", () => {
  const host = new Y.Doc({ gc: false });
  const recordEditor = { family, exposure, writerId: 2 ** 44, resume: "original" };
  const initial = { ...snapshot(host), recordEditor };
  const replica = createTextReplica(initial);
  try {
    expect(replica.draftBasis()?.recordDraft).toEqual({ exposure, pendingBatches: 0 });
    replica.text.insert(0, "A");
    const a = replica.capture();
    replica.text.insert(1, "B");
    const basis = replica.draftBasis();
    replica.text.insert(2, "C");
    Y.applyUpdate(host, a.update!);
    host.getText("t").insert(0, "peer");
    const latest = { ...exposure, body: "peer" };
    replica.acknowledge(a.count, {
      ...snapshot(host),
      recordEditor: { ...recordEditor, resume: "next", exposure: latest },
    });
    replica.receive(initial);
    expect(basis).toEqual({ family, resume: "original", recordDraft: { exposure, pendingBatches: 2 } });
    expect(replica.capture().count).toBe(1);
    Y.applyUpdate(host, replica.capture().update!);
    expect(host.getText("t").toString()).toBe("peerAB");
    expect(replica.draftBasis()).toEqual({
      family,
      resume: "next",
      recordDraft: { exposure: latest, pendingBatches: 2 },
    });
    expect(() =>
      replica.receive({ ...initial, recordEditor: { ...recordEditor, family: { ...family, body: "other" } } }),
    ).toThrow();
  } finally {
    replica.dispose();
    host.destroy();
  }
});

test("a Records writer edits the original seeded content and refuses a mixed root", async () => {
  const doc = new Y.Doc();
  await seedTextDocument(doc, "already here", 19, "a".repeat(64));
  const recordEditor = { family, exposure, writerId: 2 ** 45, resume: "original" };
  const replica = createTextReplica({ ...snapshot(doc), recordEditor });
  try {
    expect(replica.text.toString()).toBe("already here");
    replica.text.insert(0, "edit ");
    const batch = replica.capture();
    Y.applyUpdate(doc, batch.update!);
    expect(doc.getText("content").toString()).toBe("edit already here");
    doc.getText("t").insert(0, "bad");
    expect(() => replica.receive({ ...snapshot(doc), recordEditor })).toThrow();
  } finally {
    replica.dispose();
    doc.destroy();
  }
});
