import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { commands } from "./commands";
import { draftChapterFor } from "./forms";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { type Amendment, type Draft, listRecords, readRecord, saveRecord } from "./records";

const directories: string[] = [];
afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

test("authoring writes persist the exact submitted draft in its own workspace and chapter", async () => {
  const storage = createMemoryStorage();
  const workspaces = ["first", "second"].map((id) => ({
    id,
    rootPath: "/workspace",
    providerState: "ready",
    executionKind: "local",
    capabilities: { files: "write" },
  }));
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: {
      projectId: "project",
      workspaces: {
        getDefault: async () => workspaces[0],
        get: async (id: string) => workspaces.find((workspace) => workspace.id === id),
      } as never,
    },
  });
  const chapter = -2;
  const saved = { title: "Other workspace" };
  await commands["drafts.save"].run(ctx, { workspaceId: "second", chapter, values: saved });

  const submitted = { title: "Preserve this proposal", explanation: "The source window closed." };
  await commands["drafts.save-editing"].run(ctx, {
    workspaceId: "first",
    chapter,
    operationId: "authoring-edit-one",
    draft: JSON.stringify(submitted),
  });
  expect((await readRecord<Draft>(storage, "draft", "first--2")).value?.values).toEqual(submitted);
  expect((await readRecord<Draft>(storage, "draft", "second--2")).value?.values).toEqual(saved);

  await expect(
    commands["drafts.save-editing"].run(ctx, {
      workspaceId: "first",
      chapter,
      operationId: "bad-edit",
      draft: "[]",
    }),
  ).rejects.toThrow();
  expect((await readRecord<Draft>(storage, "draft", "first--2")).value?.values).toEqual(submitted);

  const newer = { title: "A later edit from another editor" };
  await commands["drafts.save"].run(ctx, { workspaceId: "first", chapter, values: newer });
  const recovered = await commands["drafts.save-editing"].run(ctx, {
    workspaceId: "first",
    chapter,
    operationId: "authoring-edit-one",
    draft: JSON.stringify(submitted),
  });
  const current = await readRecord<Draft>(storage, "draft", "first--2");
  expect(current.value?.values).toEqual(newer);
  expect(recovered).toEqual({ value: { draft: JSON.stringify(newer), revision: current.record.revision } });
});

test("invalid references leave a rule draft editable before and after reservation", async () => {
  const storage = createMemoryStorage();
  const workspaceId = "workspace";
  const chapter = 1;
  const mode = "rule";
  const draftChapter = draftChapterFor(mode, chapter);
  const kind = "amendment";
  const root = await mkdtemp(join(tmpdir(), "book-draft-"));
  directories.push(root);
  const save = (removed: string[] = []) => {
    const book = bookFixture();
    book.rules = book.rules.filter((rule) => !removed.includes(rule.ref));
    return Bun.write(join(root, BOOK_PATH), serializeBook(book));
  };
  await save();
  let readsBeforeRemoval: number | undefined;
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: {
      workspaces: {
        get: async () => {
          // Every book read resolves its workspace first, so remove the rule between two reads.
          if (readsBeforeRemoval !== undefined && --readsBeforeRemoval <= 0) await save(["D-011"]);
          return {
            id: workspaceId,
            rootPath: root,
            providerState: "ready",
            executionKind: "local",
            capabilities: { files: "write" },
          };
        },
      } as never,
    },
  });
  const input = {
    title: "Keep the draft editable",
    statement: "Keep authoring input when validation refuses it.",
    reason: "Cover authoring recovery.",
    acceptance: "The same draft can be edited and submitted.",
    related: "D-999",
  };
  await commands["drafts.save"].run(ctx, { workspaceId, chapter: draftChapter, values: input });
  const recordId = `${workspaceId}-${draftChapter}`;
  const { record } = await readRecord<Draft>(storage, "draft", recordId);
  const draft = { workspaceId, chapter, mode, expectedRevision: record.revision };
  for (const fields of [{ title: undefined }, { statement: undefined }, { title: 42 }, { statement: "   " }]) {
    const values = { ...input, related: "", ...fields };
    await expect(commands["drafts.submit"].run(ctx, { ...draft, values })).rejects.toThrow();
  }
  expect((await readRecord<Draft>(storage, "draft", recordId)).record.revision).toBe(record.revision);
  for (const related of ["D-999", "IDEA-999", "invalid"]) {
    const values = { ...input, related };
    await expect(commands["drafts.submit"].run(ctx, { ...draft, values })).resolves.toMatchObject({
      refused: { reason: expect.stringContaining(related), revision: record.revision },
    });
  }
  expect((await readRecord<Draft>(storage, "draft", recordId)).value).toMatchObject({ values: input });
  expect((await readRecord<Draft>(storage, "draft", recordId)).value?.submissionStatus).toBeUndefined();
  expect(await listRecords(storage, kind)).toHaveLength(0);
  const corrected = { ...input, related: "D-011" };
  readsBeforeRemoval = 2;
  const result = await commands["drafts.submit"].run(ctx, { ...draft, values: corrected });
  const restored = await readRecord<Draft>(storage, "draft", recordId);
  expect(restored.record.revision).not.toBe(record.revision);
  expect(result).toMatchObject({
    refused: { reason: expect.stringContaining("D-011"), revision: restored.record.revision },
  });
  expect(restored.value).toMatchObject({ values: corrected });
  expect(restored.value?.submissionStatus).toBeUndefined();
  expect(await listRecords(storage, kind)).toHaveLength(0);
  await commands["drafts.submit"].run(ctx, {
    ...draft,
    expectedRevision: restored.record.revision,
    values: { ...corrected, related: "IDEA-012" },
  });
  const effects = await listRecords<Amendment>(storage, kind);
  expect(effects).toHaveLength(1);
  const effect = effects[0]!;
  expect(effect.operations[0]?.after?.related).toEqual(["D-012"]);
});

test.each([
  true,
  false,
])("a racing submission check accepts only the same confirmed chapter draft (%s)", async (same) => {
  const original = createMemoryStorage();
  const workspaceId = "workspace";
  const chapter = draftChapterFor("chapter", 1);
  const submissionId = "submitted-chapter";
  const draft = {
    id: `${workspaceId}-${chapter}`,
    workspaceId,
    chapter,
    values: { title: "My chapter", group: "Core" },
    submissionId,
    submissionStatus: "writing",
  } satisfies Draft;
  await saveRecord(original, "draft", draft);
  let reading = 0;
  const storage = {
    ...original,
    records: {
      ...original.records,
      async read(id: Parameters<typeof original.records.read>[0]) {
        if (++reading === 2) {
          await saveRecord(original, "draft", {
            ...draft,
            submissionId: same ? submissionId : "other-submission",
            submissionStatus: "confirmed",
          });
        }
        return original.records.read(id);
      },
    },
  };
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: {
      workspaces: {
        get: async () => ({
          id: workspaceId,
          rootPath: "/workspace",
          providerState: "ready",
          executionKind: "local",
          capabilities: { files: "write" },
        }),
      } as never,
    },
  });
  const check = commands["drafts.check-submission"].run(ctx, { workspaceId, chapter, submissionId });
  if (same) await expect(check).resolves.toEqual({ confirmed: true });
  else await expect(check).rejects.toThrow("The record changed. Reload before saving.");
  expect((await readRecord<Draft>(original, "draft", draft.id)).value?.submissionStatus).toBe("confirmed");
});
