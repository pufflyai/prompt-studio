import { expect, test } from "bun:test";
import { LocalOrderer, openStore, Replica } from "pstdio-records";
import { compileMemoryRecordEdits } from "./memory-records-edits";

test("one atomic edit group carries repeated text edits and owner-local references through the real engine", async () => {
  const store = openStore({ path: ":memory:", schema: { "test.owner/note": { text: ["/body"], refs: "refs" } } });
  const replica = new Replica({ store, device: "test-device", schema: store.schema });
  replica.orderer = new LocalOrderer();
  try {
    const changes = compileMemoryRecordEdits(replica, "test.owner", { note: { text: ["/body"], refs: "refs" } }, [
      { id: "one", kind: "note", replace: { body: "Hello", refs: { "context:two": {} } } },
      { id: "one", kind: "note", text: { "/body": [{ kind: "text.insert", index: 5, text: " world" }] } },
      { id: "one", kind: "note", text: { "/body": [{ kind: "text.delete", index: 0, count: 6 }] } },
      { id: "two", kind: "note", replace: { body: "Second" } },
    ]);
    const save = replica.save(changes);
    expect(await replica.outcome(save.id)).toEqual({ status: "synced" });
    expect(store.get("test.owner:one")?.val.body).toBe("world");
    expect(store.refs("test.owner:one", "out")).toEqual([
      { src: "test.owner:one", role: "context", dst: "test.owner:two" },
    ]);
    expect(store.get("test.owner:two")?.val.body).toBe("Second");
  } finally {
    store.close();
  }
});
