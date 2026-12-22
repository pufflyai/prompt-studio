import { expect, test } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { readRecordSkill } from "./read";
import { StaleRecordSkill } from "./values";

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
const fixture = () =>
  createMemoryRecords({
    kinds: { skill: { indexes: [{ equality: ["name"] }] } },
    ownerId: source.ownerId,
    projectId: source.projectId,
  });

test("the read-only skill catalog reads inline files and verifies asset content without exposing storage metadata", async () => {
  const f = fixture();
  try {
    const asset = await f.storage.assets.stage({
      operationId: "file",
      source: new Blob(["# Skill\n"], { type: "text/markdown" }),
    });
    await f.records.commit({
      operationId: "create",
      edits: [
        {
          id: "one",
          kind: "skill",
          replace: {
            name: "review",
            description: "Review changes",
            files: { "SKILL.md": { $asset: asset }, "guide.md": "Guide" },
          },
        },
      ],
    });
    const row = (await f.records.get("one"))!;
    const skill = await readRecordSkill({
      source,
      row,
      records: f.records,
      assets: f.storage.assets,
      isCurrent: async () => true,
    });
    expect(skill).toMatchObject({
      name: "review",
      title: "review",
      project_id: "project",
      extension_id: "test.skills",
      files: [
        { path: "SKILL.md", content: "# Skill\n", encoding: "utf8" },
        { path: "guide.md", content: "Guide", encoding: "utf8" },
      ],
    });
    expect(JSON.stringify(skill)).not.toContain("$asset");
    expect(await f.records.count({ kind: "skill" })).toBe(1);
  } finally {
    await f.close();
  }
});

test("an asset read cannot publish a skill after its item changed or its contribution was disabled", async () => {
  const f = fixture();
  try {
    const asset = await f.storage.assets.stage({ operationId: "file", source: new Blob(["Secret stale text"]) });
    await f.records.commit({
      operationId: "create",
      edits: [
        {
          id: "one",
          kind: "skill",
          replace: {
            name: "review",
            description: "Before",
            files: { "SKILL.md": { $asset: asset } },
          },
        },
      ],
    });
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const row = (await f.records.get("one"))!;
    const pending = readRecordSkill({
      source,
      row,
      records: f.records,
      assets: {
        ...f.storage.assets,
        async read(ref) {
          entered.resolve();
          await release.promise;
          return f.storage.assets.read(ref);
        },
      },
      isCurrent: async () => true,
    });
    await entered.promise;
    await f.records.commit({
      operationId: "change",
      edits: [{ id: "one", kind: "skill", set: { "/description": "After" } }],
    });
    release.resolve();
    await expect(pending).rejects.toBeInstanceOf(StaleRecordSkill);
    await expect(
      readRecordSkill({
        source,
        row: (await f.records.get("one"))!,
        records: f.records,
        assets: f.storage.assets,
        isCurrent: async () => false,
      }),
    ).rejects.toBeInstanceOf(StaleRecordSkill);
  } finally {
    await f.close();
  }
});

test("corrupt or oversized asset streams fail integrity and release their owned readers", async () => {
  const f = fixture();
  try {
    const asset = await f.storage.assets.stage({ operationId: "file", source: new Blob(["Expected"]) });
    await f.records.commit({
      operationId: "create",
      edits: [
        {
          id: "one",
          kind: "skill",
          replace: {
            name: "review",
            description: "Review",
            files: { "SKILL.md": { $asset: asset } },
          },
        },
      ],
    });
    const row = (await f.records.get("one"))!;
    let cancelled = false;
    const assets = {
      ...f.storage.assets,
      async read() {
        return new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new TextEncoder().encode("Oversized bytes"));
          },
          cancel() {
            cancelled = true;
          },
        });
      },
    };
    await expect(
      readRecordSkill({ source, row, records: f.records, assets, isCurrent: async () => true }),
    ).rejects.toThrow("integrity");
    expect(cancelled).toBeTrue();
    const corrupt = {
      ...f.storage.assets,
      async read() {
        return new Blob(["Wrong!!!"]).stream();
      },
    };
    await expect(
      readRecordSkill({ source, row, records: f.records, assets: corrupt, isCurrent: async () => true }),
    ).rejects.toThrow("integrity");
    const failed = {
      ...f.storage.assets,
      async read() {
        throw new Error("disk failure");
      },
    };
    await expect(
      readRecordSkill({ source, row, records: f.records, assets: failed, isCurrent: async () => true }),
    ).rejects.toThrow("disk failure");
  } finally {
    await f.close();
  }
});

test("the catalog reads a large skill across a split UTF-8 character without storing the file in the record", async () => {
  const f = fixture();
  try {
    const content = "🦊東京".repeat(150_000);
    const bytes = new TextEncoder().encode(content);
    const asset = await f.storage.assets.stage({
      operationId: "large",
      source: new Blob([bytes], { type: "text/markdown" }),
    });
    await f.records.commit({
      operationId: "save",
      edits: [
        {
          id: "large",
          kind: "skill",
          replace: { name: "large", description: "Full text", files: { "SKILL.md": { $asset: asset } } },
        },
      ],
    });
    const row = (await f.records.get("large"))!;
    expect(JSON.stringify(row.value).length).toBeLessThan(1024);
    const read = async () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of [bytes.subarray(0, 2), bytes.subarray(2, 1048577), bytes.subarray(1048577)])
            controller.enqueue(chunk);
          controller.close();
        },
      });
    const skill = await readRecordSkill({
      source,
      row,
      records: f.records,
      assets: { read },
      isCurrent: async () => true,
    });
    expect(skill.files[0]?.content).toBe(content);
  } finally {
    await f.close();
  }
});
