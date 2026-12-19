import { expect, test } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { readRecordSkillPage } from "./page";

const source = {
  projectId: "project",
  ownerId: "test.skills",
  extensionInstanceId: "test.skills",
  installedExtensionId: "installed",
  installName: "skills",
  contributionId: "project-skills",
  kind: "skill",
  createdAt: "2026-12-11T00:00:00.000Z",
  updatedAt: "2026-12-11T00:00:00.000Z",
};

test("an invalid bounded source page remains empty with a cursor, and duplicate names never reach agents", async () => {
  const f = createMemoryRecords({
    kinds: { skill: { indexes: [{ equality: ["name"] }] } },
    projectId: source.projectId,
    ownerId: source.ownerId,
  });
  try {
    await f.records.commit({
      operationId: "seed",
      edits: Array.from({ length: 5 }, (_, index) => ({
        id: String(index),
        kind: "skill",
        replace: {
          name: index < 3 ? "duplicate" : `skill-${index}`,
          description: "Skill",
          files: index === 0 ? {} : { "SKILL.md": "# Skill" },
        },
      })),
    });
    const limits: number[] = [];
    const records = {
      ...f.records,
      async query(input: Parameters<typeof f.records.query>[0]) {
        limits.push(input.limit);
        return f.records.query(input);
      },
    };
    const binding = { source, records, assets: f.storage.assets, isCurrent: async () => true };
    const first = await readRecordSkillPage(binding, { limit: 3 });
    expect(first.items).toEqual([]);
    expect(first.nextCursor).toBeString();
    expect(first.diagnostics).toHaveLength(3);
    const second = await readRecordSkillPage(binding, { limit: 3, after: first.nextCursor! });
    expect(second.items.map((skill) => skill.name)).toEqual(["skill-3", "skill-4"]);
    expect(second.nextCursor).toBeNull();
    expect(limits).toEqual([3, 3]);
    expect(await f.records.count({ kind: "skill" })).toBe(5);
  } finally {
    await f.close();
  }
});

test("name reads use their declared equality index and retain same-name ambiguity diagnostics", async () => {
  const f = createMemoryRecords({
    kinds: { skill: { indexes: [{ equality: ["name"] }] } },
    projectId: source.projectId,
    ownerId: source.ownerId,
  });
  try {
    await f.records.commit({
      operationId: "seed",
      edits: ["one", "two"].map((id) => ({
        id,
        kind: "skill",
        replace: {
          name: "review",
          description: "Duplicate",
          files: { "SKILL.md": "Text" },
        },
      })),
    });
    const page = await readRecordSkillPage(
      { source, records: f.records, assets: f.storage.assets, isCurrent: async () => true },
      { name: "review", limit: 2 },
    );
    expect(page.items).toEqual([]);
    expect(page.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "duplicate_skill_name",
      "duplicate_skill_name",
    ]);
  } finally {
    await f.close();
  }
});
