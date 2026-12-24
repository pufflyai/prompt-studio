import { describe, expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import { sortedBySortOrder } from "../utils/sort";
import { definitionEdit, statusesCollection, tagsCollection } from "./definition-query";
import { plannerStorage } from "./planner-storage.fixture";
import { DEFAULT_STATUSES, DEFAULT_TAGS, seedDefaultStatuses, seedDefaultTags } from "./seed";

describe("seedDefaultStatuses", () => {
  test("creates the default board columns with ids", async () => {
    const storage = plannerStorage();

    const created = await seedDefaultStatuses(storage);

    expect(created).toHaveLength(DEFAULT_STATUSES.length);
    expect(created.map((status) => status.name)).toEqual(DEFAULT_STATUSES.map((status) => status.name));
    for (const status of created) expect(status.id).toBeTruthy();

    const stored = await statusesCollection(storage).list();
    expect(stored).toHaveLength(DEFAULT_STATUSES.length);
    expect(stored.every((status) => Boolean(status.id))).toBe(true);
  });

  test("is idempotent — does not duplicate on re-run", async () => {
    const storage = plannerStorage();

    await seedDefaultStatuses(storage);
    const second = await seedDefaultStatuses(storage);

    const stored = await statusesCollection(storage).list();
    expect(stored).toHaveLength(DEFAULT_STATUSES.length);
    expect(second).toHaveLength(DEFAULT_STATUSES.length);
  });

  test("does not duplicate defaults when seeded concurrently", async () => {
    const storage = plannerStorage();

    await Promise.all([seedDefaultStatuses(storage), seedDefaultStatuses(storage)]);

    const stored = await statusesCollection(storage).list();
    expect(stored).toHaveLength(DEFAULT_STATUSES.length);
  });

  test("completes a partial default seed before the seeded marker is written", async () => {
    const storage = plannerStorage();
    await statusesCollection(storage).put(DEFAULT_STATUSES[0].id, DEFAULT_STATUSES[0]);

    const seeded = await seedDefaultStatuses(storage);

    expect(seeded.map((status) => status.id)).toEqual(DEFAULT_STATUSES.map((status) => status.id));
  });

  test("does not recreate deleted defaults after seeding completed", async () => {
    const storage = plannerStorage();
    await seedDefaultStatuses(storage);

    await statusesCollection(storage).delete(DEFAULT_STATUSES[0].id);
    const seeded = await seedDefaultStatuses(storage);

    expect(seeded.map((status) => status.id)).not.toContain(DEFAULT_STATUSES[0].id);
  });
});

describe("seedDefaultTags", () => {
  test("does not duplicate defaults when seeded concurrently", async () => {
    const storage = plannerStorage();

    await Promise.all([seedDefaultTags(storage), seedDefaultTags(storage)]);

    const stored = sortedBySortOrder(await tagsCollection(storage).list());
    expect(stored.map((tag) => tag.name)).toEqual(["Priority", "Type", "Complexity"]);
    expect(stored.find((tag) => tag.id === "default-type")?.type).toBe("single_select");
  });

  test("completes a partial tag seed without replacing customized records", async () => {
    const storage = plannerStorage();
    const priority = DEFAULT_TAGS[0]();
    const customized = {
      ...priority,
      name: "Urgency",
      options: priority.options.map((option) => ({ ...option, color: "purple", icon: "star" })),
    };
    await tagsCollection(storage).put(customized.id, customized);

    const results = await Promise.all([seedDefaultTags(storage), seedDefaultTags(storage)]);

    expect(results[0].map((tag) => tag.id)).toEqual(["default-priority", "default-type", "default-complexity"]);
    for (const seeded of results) expect(seeded.find((tag) => tag.id === customized.id)).toEqual(customized);
    expect(await tagsCollection(storage).get(customized.id)).toEqual(customized);
    expect(sortedBySortOrder(await seedDefaultTags(storage))).toEqual(results[0]);
  });
});

test("a partially seeded board keeps a renamed default column", async () => {
  const storage = plannerStorage();
  const custom = { ...DEFAULT_STATUSES[0], name: "Ideas" };
  await statusesCollection(storage).put(custom.id, custom);
  expect(await seedDefaultStatuses(storage)).toContainEqual(custom);
});

test("first-use seeding saves definitions and marker in a single operation across callers", async () => {
  const storage = plannerStorage();
  const operations: number[] = [];
  const other = {
    ...storage,
    records: {
      ...storage.records,
      commit: async (input: Parameters<typeof storage.records.commit>[0]) => {
        operations.push(input.edits.length);
        return storage.records.commit(input);
      },
    },
  };
  const [left, right] = await Promise.all([seedDefaultStatuses(other), seedDefaultStatuses({ ...other })]);
  expect(left).toEqual(right);
  expect(operations.length).toBeGreaterThan(0);
  expect(operations.every((length) => length === DEFAULT_STATUSES.length + 1)).toBe(true);
});

test("an imported completion marker keeps the next page of custom columns and never adds new defaults", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const edits = Array.from({ length: 104 }, (_, i) =>
    definitionEdit(storage, "ticket-statuses", { ...DEFAULT_STATUSES[0], id: `status-${i}`, sortOrder: i }),
  );
  await records.commit({
    operationId: "import",
    edits: [
      ...edits,
      {
        id: projectRecordId(records.projectId, "__pstdio-planner:default-statuses-seeded"),
        kind: "setting",
        replace: { value: true },
      },
    ],
  });
  const statuses = await seedDefaultStatuses(storage);
  expect(statuses).toHaveLength(104);
  expect(statuses.at(-1)?.id).toBe("status-103");
});

test("first sync expires the seed observation and preserves a newly arrived custom column", async () => {
  const storage = plannerStorage();
  const custom = { ...DEFAULT_STATUSES[0], name: "Team backlog" };
  let commits = 0;
  const joining = {
    ...storage,
    records: {
      ...storage.records,
      commit: async (input: Parameters<typeof storage.records.commit>[0]) => {
        if (++commits === 1) {
          await statusesCollection(storage).put(custom.id, custom);
          throw new Error("observation_expired");
        }
        expect(input.conditional).toBe(true);
        expect(input.edits).not.toContainEqual(definitionEdit(storage, "ticket-statuses", DEFAULT_STATUSES[0]));
        return storage.records.commit(input);
      },
    },
  };
  expect(await seedDefaultStatuses(joining)).toContainEqual(custom);
  expect(await seedDefaultStatuses(joining)).toHaveLength(DEFAULT_STATUSES.length);
  expect(commits).toBe(2);
});

test.each([
  ["observation_expired", 5],
  ["storage unavailable", 1],
] as const)("first-use seeding bounds attempts on %s", async (message, expected) => {
  const storage = plannerStorage();
  let attempts = 0;
  const records = {
    ...storage.records,
    async commit() {
      attempts++;
      throw new Error(message);
    },
  };
  await expect(seedDefaultStatuses({ ...storage, records })).rejects.toThrow(message);
  expect(attempts).toBe(expected);
});
