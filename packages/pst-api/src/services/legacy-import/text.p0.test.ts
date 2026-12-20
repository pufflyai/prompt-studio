import { expect, test } from "bun:test";
import { emptyRecord, mergeText, openStore, Replica, textEdit } from "pstdio-records";
import { openOrderedText } from "pstdio-sync/records";
import * as Y from "yjs";

const initial = async (id: string, body: string) => {
  const { document } = await openOrderedText(id, "lifetime", ["value", "body"], { value: { body } });
  try {
    return Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");
  } finally {
    document.destroy();
  }
};

test("a released text field keeps its original Yjs root and seed through further edits", async () => {
  for (const body of ["", "first line\nsecond line"]) {
    const original = await initial("note", body);
    expect(mergeText([original]).text).toBe(body);
    const edited = mergeText([original, textEdit(original, `${body} continued`)]);
    expect(edited.text).toBe(`${body} continued`);
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, Buffer.from(edited.state, "base64"));
      expect(doc.getText("content").toString()).toBe(edited.text);
      expect(doc.share.has("t")).toBe(false);
      expect(doc.getMap("text-seeds").size).toBe(1);
    } finally {
      doc.destroy();
    }
    expect(() => mergeText([original, textEdit(undefined, "unrelated")])).toThrow();
    const unrelated = await initial("different", body);
    expect(() => mergeText([original, unrelated])).toThrow();
  }
});

test("returning imported text merges a descendant and recovers an unrelated seed", async () => {
  const kind = "example.notes/note";
  const schema = { [kind]: { text: ["/body"] } };
  const original = await initial("note", "base");
  const descendant = mergeText([original, textEdit(original, "their base")]);
  const unrelated = await initial("other", "base");
  for (const remote of [descendant, { text: "base", state: unrelated }]) {
    const store = openStore({ path: ":memory:", schema });
    try {
      const local = new Replica({ store, device: "A", schema });
      const row = emptyRecord("note", kind);
      row.val = { body: "base" };
      row.texts = { "/body": original };
      row.stamps = { "/body": [0, "legacy"] };
      store.commit({ puts: [row], meta: { legacy: { state: "converted" } } });
      const save = local.saveValue(row.id, kind, { body: "base plus mine" })!;
      const joined = local.tryAdoptConvertedPeer({
        buckets: Array.from({ length: 256 }, (_, i) => i),
        refound: true,
        upToSeq: 0,
        upToPos: 0,
        epoch: 1,
        manifest: "peer",
        pages: {},
        devices: {},
        records: [{ ...row, val: { body: remote.text }, texts: { "/body": remote.state } }],
      });
      expect(joined).toBe(true);
      await store.durable();
      if (remote === descendant) {
        expect(store.get("note")?.val.body).toBe("their base plus mine");
        expect(local.pendingCount()).toBe(1);
      } else {
        expect(store.get("note")?.val.body).toBe("base");
        expect(store.outcome(save.id)?.detail).toMatchObject({ save, dropped: [{ id: "note", path: "/body" }] });
        expect(local.pendingCount()).toBe(0);
      }
    } finally {
      store.close();
    }
  }
});
