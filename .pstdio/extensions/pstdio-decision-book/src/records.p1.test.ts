import { expect, test } from "bun:test";
import { deleteRecord, digest, listRecords, readRecord, saveRecord } from "./records";
import { bookStorage } from "./records.fixture";

test("project records persist values and content hashes ignore property order", async () => {
  const storage = bookStorage();
  const draft = { id: "draft-one", values: { title: "Keep this draft" } };
  await saveRecord(storage, "draft", draft);
  expect((await readRecord<typeof draft>(storage, "draft", draft.id)).value).toEqual(draft);
  expect(await listRecords(storage, "draft")).toEqual([draft]);
  expect(digest(draft)).toBe(digest({ values: draft.values, id: draft.id }));
});

test("a new draft can reuse a discarded draft's identity", async () => {
  const storage = bookStorage();
  const original = { id: "workspace-one-chapter-one", values: { kind: "assertion" } };
  await saveRecord(storage, "draft", original);
  await deleteRecord(storage, "draft", original.id);
  expect(await listRecords(storage, "draft")).toEqual([]);

  const replacement = { ...original, values: { kind: "measurement" } };
  await saveRecord(storage, "draft", replacement);
  expect((await readRecord<typeof replacement>(storage, "draft", original.id)).value).toEqual(replacement);
  expect(await listRecords(storage, "draft")).toEqual([replacement]);
});

test("a large draft keeps its revision across unrelated writes and rejects stale edits after reuse", async () => {
  const storage = bookStorage();
  const draft = { id: "workspace-1", values: { reason: "文".repeat(420000) } };
  await saveRecord(storage, "draft", draft);
  const { record, value } = await readRecord(storage, "draft", draft.id);
  expect(value).toEqual(draft);
  await saveRecord(storage, "draft", { ...draft, id: "workspace-2" });
  await deleteRecord(storage, "draft", draft.id, record.revision);
  await saveRecord(storage, "draft", draft);
  await expect(saveRecord(storage, "draft", { id: draft.id, values: {} }, record.revision)).rejects.toThrow("changed");
  const page = await storage.records.query({ kind: "draft", limit: 2 });
  expect(JSON.stringify(page.rows).length).toBeLessThan(4000);
});
