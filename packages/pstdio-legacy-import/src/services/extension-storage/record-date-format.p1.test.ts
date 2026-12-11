import { expect, test } from "bun:test";
import { createMemoryStorage } from "pstdio-legacy-import/testing";
import { fingerprint, type Json, type StorageDateFormat, type StorageRecordIndex } from "pstdio-sync-contracts";
import { createDocumentStorageDBService } from "./document-storage";
import { createExtensionStorageFixture } from "./extension-storage.fixture";
import { installDateFormatIndex } from "./record-date-format";
import { formatCachePrefix } from "./record-format-key";

test("viewer date text and calendar predicates run before page selection and stay current after writes", async () => {
  const f = await createExtensionStorageFixture();
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "calendar" };
    for (const records of [
      createDocumentStorageDBService(f.db).open({ owner }).records,
      createMemoryStorage(owner).records,
    ]) {
      const indexes = [{ name: "dates", fields: { date: { path: ["date"], type: "string" as const } } }];
      await records.commit({
        operationId: "seed",
        edits: [
          { recordId: "a", replace: { date: "2026-11-14T01:00:00Z", body: "large body".repeat(1000) } },
          { recordId: "b", replace: { date: "2026-11-14T10:00:00Z" } },
        ],
      });
      await records.defineIndexes(indexes);
      const formats = {
        calendar: { field: "date", locale: "de-DE", timeZone: "America/New_York", part: "day" },
        text: { field: "date", locale: "de-DE", timeZone: "America/New_York", part: "text" },
      };
      const query = {
        index: "dates",
        formats,
        fields: ["text"],
        where: { field: "calendar", op: "eq", value: 20261114 },
        limit: 1,
      };
      expect((await records.query(query as never)).records.map(({ fields }) => fields.text)).toEqual(["14.11.2026"]);
      await records.defineIndexes(indexes);
      expect(
        (
          await records.aggregate({
            index: "dates",
            formats,
            where: { field: "text", op: "textContains", value: "13.11" },
          } as never)
        ).count,
      ).toBe(1);
      await records.commit({
        operationId: "edit",
        edits: [{ recordId: "a", set: { "/date": "2026-11-14T12:00:00Z" } }],
      });
      expect(
        (
          await records.aggregate({
            index: "dates",
            formats,
            where: { field: "calendar", op: "eq", value: 20261114 },
          } as never)
        ).count,
      ).toBe(2);
    }
  } finally {
    await f.close();
  }
});

test("transitional date formats repair older caches and keep both record shapes current after edits", async () => {
  const fixture = await createExtensionStorageFixture();
  try {
    const owner = { workbenchId: fixture.projectAId, extensionId: "transition-calendar" };
    const records = createDocumentStorageDBService(fixture.db).open({ owner }).records;
    const date = { path: ["due"], type: "string" as const };
    const index = { name: "dates", prefix: "new:", legacyRecordPrefix: "old:", fields: { due: date } };
    const format = { field: "due", locale: "en", timeZone: "UTC", part: "day" as const };
    await records.defineIndexes([index]);
    await records.commit({
      operationId: "seed",
      edits: [
        { recordId: "old:a", replace: { value: { due: "2026-11-14" } } },
        { recordId: "new:b", replace: { due: "2026-11-14" } },
        { recordId: "new:a", replace: { due: "2026-12-01" } },
      ],
    });
    const query = { index: index.name, formats: { day: format }, fields: ["day"] };
    expect((await records.query(query)).records.map((row) => row.fields.day)).toEqual([20261114, 20261114]);
    // The earlier hidden index definition lost the legacy prefix when it was persisted.
    await installDateFormatIndex(fixture.db, owner, {
      name: formatCachePrefix + JSON.stringify([index.name, await fingerprint(index), await fingerprint(format)]),
      prefix: index.prefix,
      fields: {
        value: {
          path: ["source"],
          type: "number",
          derive: { kind: "date", source: date, format: { locale: "en", timeZone: "UTC", part: "day" } },
        },
      },
    });
    const edit = (operationId: string, due: string) =>
      records.commit({
        operationId,
        edits: [
          { recordId: "old:a", replace: { value: { due } } },
          { recordId: "new:b", replace: { due } },
        ],
      });
    const matching = async (value: number) =>
      (
        await records.query({
          ...query,
          where: { field: "day", op: "eq", value },
        })
      ).records
        .map((row) => row.recordId)
        .sort();
    await edit("edit-before-repair", "2026-11-15");
    expect(await matching(20261115)).toEqual(["new:b", "old:a"]);
    await edit("edit-after-repair", "2026-11-16");
    expect(await matching(20261115)).toEqual([]);
    expect(await matching(20261116)).toEqual(["new:b", "old:a"]);
    expect(await matching(20261201)).toEqual([]);
    await records.commit({ operationId: "uncover-native", edits: [{ recordId: "old:a", deleted: true }] });
    expect(await matching(20261201)).toEqual(["new:a"]);
  } finally {
    await fixture.close();
  }
});

test("a revision-only query does not backfill date formats", async () => {
  const fixture = await createExtensionStorageFixture();
  try {
    let backfillReads = 0;
    const service = createDocumentStorageDBService(fixture.db, undefined, (event) => {
      if (event.phase === "format-index-records-read") backfillReads += event.records ?? 0;
    });
    const records = service.open({ owner: { workbenchId: fixture.projectAId, extensionId: "dates" } }).records;
    await records.defineIndexes([{ name: "dates", fields: { date: { path: ["date"], type: "string" } } }]);
    await records.commit({ operationId: "seed", edits: [{ recordId: "a", replace: { date: "2026-11-14" } }] });
    const query = {
      index: "dates",
      formats: { day: { field: "date", locale: "en", timeZone: "UTC", part: "day" as const } },
      fields: ["day"],
    };
    const empty = await records.query({ ...query, limit: 0 });
    expect(empty.records).toEqual([]);
    expect(backfillReads).toBe(0);
    const page = await records.query({ ...query, limit: 1, revision: empty.revision });
    expect(page.records.map(({ fields }) => fields.day)).toEqual([20261114]);
    expect(backfillReads).toBe(1);
  } finally {
    await fixture.close();
  }
});

test("public index names in the old format prefix survive catalog and format preparation", async () => {
  const fixture = await createExtensionStorageFixture();
  try {
    const records = createDocumentStorageDBService(fixture.db).open({
      owner: { workbenchId: fixture.projectAId, extensionId: "legacy-calendar" },
    }).records;
    const index: StorageRecordIndex = {
      name: "@pstdio/query-format/dates",
      fields: { date: { path: ["date"], type: "string" } },
    };
    const format: StorageDateFormat = { field: "date", locale: "en", timeZone: "UTC", part: "day" };
    const collision = `@pstdio/query-format/${JSON.stringify([
      index.name,
      await fingerprint(index as unknown as Json),
      await fingerprint(format as unknown as Json),
    ])}`;
    const declarations = [index, { ...index, name: collision }];
    await records.defineIndexes(declarations);
    await records.commit({ operationId: "seed", edits: [{ recordId: "a", replace: { date: "2026-11-14" } }] });
    const page = await records.query({ index: index.name, formats: { day: format }, fields: ["day"] });
    expect(page.records[0]?.fields.day).toBe(20261114);
    await records.defineIndexes(declarations);
    expect((await records.query({ index: collision })).records[0]?.fields.date).toBe("2026-11-14");
  } finally {
    await fixture.close();
  }
});

test("active root and related date formats survive eviction of older viewer caches", async () => {
  const fixture = await createExtensionStorageFixture();
  try {
    const records = createDocumentStorageDBService(fixture.db).open({
      owner: { workbenchId: fixture.projectAId, extensionId: "date-cache" },
    }).records;
    const index: StorageRecordIndex = { name: "dates", fields: { date: { path: ["date"], type: "string" } } };
    await records.defineIndexes([index, { ...index, name: "related-dates" }]);
    await records.commit({ operationId: "seed", edits: [{ recordId: "a", replace: { date: "2026-11-14" } }] });
    const formats = (
      await Promise.all(
        Array.from({ length: 129 }, async (_, i) => {
          const format: StorageDateFormat = {
            field: "date",
            locale: `en-x-l${String(i).padStart(3, "0")}`,
            timeZone: "UTC",
            part: "day",
          };
          return { format, hash: await fingerprint(format as unknown as Json) };
        }),
      )
    ).sort((a, b) => (a.hash < b.hash ? -1 : 1));
    for (let start = 0; start < 128; start += 32)
      await records.query({
        index: "dates",
        fields: [],
        limit: 1,
        formats: Object.fromEntries(formats.slice(start, start + 32).map(({ format }, i) => [`date${i}`, format])),
      });
    const result = await records.query({
      index: "dates",
      fields: ["old", "new"],
      limit: 1,
      formats: { old: formats[0].format, new: formats[128].format },
    });
    expect(result.records[0].fields).toEqual({ old: 20261114, new: 20261114 });
    const related = await records.query({
      index: "dates",
      fields: ["old"],
      limit: 1,
      formats: { old: formats[0].format },
      related: { "related-dates": { formats: { fresh: formats[128].format } } },
      where: {
        exists: {
          index: "related-dates",
          on: [{ sourceField: "date", relatedField: "date" }],
          where: { field: "fresh", op: "eq", value: 20261114 },
        },
      },
    });
    expect(related.records[0].fields.old).toBe(20261114);
  } finally {
    await fixture.close();
  }
});
