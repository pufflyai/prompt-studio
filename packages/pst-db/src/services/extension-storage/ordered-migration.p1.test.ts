import { afterEach, expect, test } from "bun:test";
import { convertLegacyOwner } from "../../db/legacy-record-conversion";
import { openReleasedNativeText } from "../../db/legacy-records/native-text.fixture";
import { createResourceRecords as createLegacyRecords } from "../../db/legacy-records/resource-records";
import { createUnadmittedLegacyFixture } from "../../db/legacy-records/unadmitted.fixture";
import { createDocumentStorageDBService } from "../../legacy/services/extension-storage/document-storage";
import { populateExtensionStorageFixture } from "../../legacy/services/extension-storage/extension-storage.fixture";
import { createOrderedLogStore } from "../../legacy/services/extension-storage/ordered-log-store";
import { createProjectionStatistics } from "../../legacy/services/extension-storage/projection-statistics";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
const fixture = async () => {
  const f = await populateExtensionStorageFixture(await createUnadmittedLegacyFixture());
  cleanup.push(f.close);
  const owner = { workbenchId: f.projectAId, extensionId: "example.migration" };
  const statistics = createProjectionStatistics(f.db);
  cleanup.push(statistics.flush);
  return { ...f, owner, legacy: createLegacyRecords(f.db, owner, { statistics, changed: () => {} }) };
};

test("legacy migration retains deleted values and explicit native field history without a second sync owner", async () => {
  const f = await fixture();
  await f.legacy.commit({
    operationId: "old",
    edits: [
      { recordId: "removed", replace: { saved: "retained" }, shared: [{ kind: "map.set", key: "kept", value: true }] },
      { recordId: "ticket", replace: { title: "plain\ntitle", content: "first\nlast" } },
    ],
  });
  await f.legacy.commit({ operationId: "delete", edits: [{ recordId: "removed", deleted: true }] });
  const key = "d".repeat(64);
  await f.legacy.bindText({ recordId: "ticket", field: "/content", documentKey: key });
  await openReleasedNativeText(f.db, f.owner, key).save("EDIT first\nlast");
  await convertLegacyOwner(f.db, f.owner);
  const service = createDocumentStorageDBService(f.db);
  const records = service.open({ owner: f.owner }).records;
  expect((await records.read("ticket")).value).toEqual({ title: "plain\ntitle", content: "EDIT first\nlast" });
  await records.commit({ operationId: "restore", edits: [{ recordId: "removed", deleted: false }] });
  expect((await records.read("removed")).value).toEqual({ saved: "retained" });
  expect((await records.read("removed")).shared).toEqual({ kind: "map", value: { kept: true } });
  const native = service.openNativeTextDocument({ owner: f.owner, fileId: key });
  expect(await native.read()).toBe("EDIT first\nlast");
  await native.save("EDIT first\nlast AGAIN");
  expect((await records.read("ticket")).value).toEqual({ title: "plain\ntitle", content: "EDIT first\nlast AGAIN" });
  expect(await service.documents.list(f.owner)).not.toContain(JSON.stringify(["native-markdown", key]));
});

test("the first indexed query after upgrade returns an ordered revision usable by a conditional save", async () => {
  const f = await fixture();
  await f.legacy.defineIndexes([
    {
      name: "titles",
      fields: { title: { path: ["title"], type: "string" } },
      orderBy: [{ field: "title", direction: "asc" }],
    },
  ]);
  await f.legacy.commit({ operationId: "old-query", edits: [{ recordId: "card", replace: { title: "old" } }] });
  await convertLegacyOwner(f.db, f.owner);
  const records = createDocumentStorageDBService(f.db).open({ owner: f.owner }).records;
  const page = await records.query({ index: "titles", fields: ["title"] });
  expect(() => JSON.parse(page.records[0]!.revision)).not.toThrow();
  await records.commit({
    operationId: "query-save",
    edits: [{ recordId: "card", expectedRevision: page.records[0]!.revision, set: { "/title": "new" } }],
  });
  expect((await records.query({ index: "titles", fields: ["title"] })).records[0]!.fields).toEqual({ title: "new" });
  expect((await records.aggregate({ index: "titles" })).count).toBe(1);
});

test("reading an outcome before any record access cannot bypass the owner's upgrade", async () => {
  const f = await fixture();
  await f.legacy.commit({ operationId: "old-outcome", edits: [{ recordId: "card", replace: { title: "retained" } }] });
  await convertLegacyOwner(f.db, f.owner);
  const records = createDocumentStorageDBService(f.db).open({ owner: f.owner }).records;
  expect(await records.outcome("unknown")).toBeUndefined();
  const record = await records.read("card");
  expect(() => JSON.parse(record.revision)).not.toThrow();
  await records.commit({
    operationId: "after-outcome",
    edits: [{ recordId: "card", expectedRevision: record.revision, set: { "/title": "saved" } }],
  });
  expect((await records.read("card")).value).toEqual({ title: "saved" });
});

test("a log owner created before record access still converts its legacy records", async () => {
  const f = await fixture();
  await f.legacy.commit({
    operationId: "legacy-save",
    edits: [{ recordId: "retained", replace: { title: "Original" } }],
  });
  await createOrderedLogStore(f.db, {
    owner: f.owner,
    name: "activity",
    scope: "project",
    stream: "laptop",
    writerId: "laptop",
  }).append({ text: "Created the shared integer owner" });
  await convertLegacyOwner(f.db, f.owner);
  const records = createDocumentStorageDBService(f.db).open({ owner: f.owner }).records;
  expect((await records.read("retained")).value).toEqual({ title: "Original" });
  await records.commit({
    operationId: "after-conversion",
    edits: [{ recordId: "retained", set: { "/title": "Changed" } }],
  });
  expect((await records.read("retained")).value).toEqual({ title: "Changed" });
});
