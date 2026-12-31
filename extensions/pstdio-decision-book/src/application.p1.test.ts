import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { amendmentCommands as commands } from "./amendments";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { type Amendment, amendmentDigest, readRecord } from "./records";
import { readRepository, writeRepository } from "./repository";

test("removal recovers after a post-write storage failure and protects its application journal", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-application-"));
  const project = join(root, "project");
  const extensionId = "pstdio.decision-book";
  let armed = false;
  try {
    await mkdir(join(project, dirname(BOOK_PATH)), { recursive: true });
    const book = bookFixture();
    const original = serializeBook(book);
    await writeFile(join(project, BOOK_PATH), original);
    const workspace = {
      id: "working",
      rootPath: project,
      providerState: "ready",
      executionKind: "local",
      capabilities: { files: "write" },
      isDefault: false,
    };
    const storage = createMemoryStorage();
    const [ctx] = makeCommandArgs({
      storage,
      params: {},
      overrides: {
        extensionId,
        workspaces: {
          get: async () => workspace,
          list: async () => [workspace],
        } as never,
      },
    });
    const input = {
      workspaceId: "working",
      title: "Remove rule",
      reason: "No longer required",
      operations: [{ type: "REMOVE" as const, before: book.rules[0], after: null }],
    };
    const amendment = await commands["amendments.create"].run(ctx, input);
    const apply = { id: amendment.id, expectedDigest: amendmentDigest(amendment) };
    const commit = storage.records.commit.bind(storage.records);
    storage.records.commit = async (group) => {
      if (armed && (await readFile(join(project, BOOK_PATH), "utf8")) !== original) {
        armed = false;
        throw new Error("Final marker unavailable");
      }
      return commit(group);
    };
    armed = true;
    await expect(commands["amendments.apply"].run(ctx, apply)).rejects.toThrow("Final marker unavailable");
    expect((await readRepository(ctx, "working")).book?.retired).toContain(book.rules[0].ref);
    expect((await readRecord<Amendment>(storage, "amendment", amendment.id)).value?.appliedRevision).toBeNull();
    const pending = (await readBook(ctx, { workspaceId: "working" })).amendments[0];
    expect(pending).toMatchObject({ id: amendment.id, issues: [], appliedRevision: null });
    await expect(commands["amendments.create"].run(ctx, { ...input, id: amendment.id })).rejects.toThrow("pending");
    await expect(commands["amendments.reconcile"].run(ctx, apply)).rejects.toThrow("pending");
    await expect(commands["amendments.discard"].run(ctx, { id: amendment.id })).rejects.toThrow("pending");
    await expect(commands["amendments.cancel-application"].run(ctx, { id: amendment.id })).rejects.toThrow(
      "file changed",
    );
    const recovered = await commands["amendments.apply"].run(ctx, apply);
    expect(recovered.appliedRevision).toBeTruthy();
    const saved = await readFile(join(project, BOOK_PATH), "utf8");
    await expect(writeRepository(ctx, "working", original, book)).rejects.toThrow("changed");
    expect(await readFile(join(project, BOOK_PATH), "utf8")).toBe(saved);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("two applies at the same time leave the amendment applied or ready to try again", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-overlap-"));
  try {
    const book = bookFixture();
    const [rule] = book.rules;
    Object.assign(rule, { status: "proposed" });
    await mkdir(join(root, dirname(BOOK_PATH)), { recursive: true });
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    const workspace = {
      id: "working",
      rootPath: root,
      providerState: "ready",
      executionKind: "local",
      capabilities: { files: "write" },
    };
    const storage = createMemoryStorage();
    // Applying asks for the workspace twice: before reading the book and before writing it.
    let calls = 0;
    let second: Promise<unknown> | undefined;
    const reached = Promise.withResolvers<void>();
    const written = Promise.withResolvers<void>();
    const get = async () => {
      const call = ++calls;
      if (call === 2) {
        await Bun.sleep(5);
        second = apply().catch(() => {});
        await reached.promise;
      }
      if (call === 4) {
        reached.resolve();
        await written.promise;
      }
      return workspace;
    };
    const [ctx] = makeCommandArgs({ storage, params: {}, overrides: { workspaces: { get } as never } });
    const operations = [{ type: "AMEND" as const, before: rule, after: { ...rule, status: "accepted" as const } }];
    const input = { workspaceId: "working", title: "Accept", reason: "Ready", operations };
    const amendment = await commands["amendments.create"].run(ctx, input as never);
    const apply = async () =>
      commands["amendments.apply"].run(ctx, { id: amendment.id, expectedDigest: amendmentDigest(amendment) });
    calls = 0;
    await apply().catch(() => {});
    written.resolve();
    await second;
    expect((await apply()).appliedRevision).toBeTruthy();
    expect((await readRepository(ctx, "working")).book?.rules[0].status).toBe("accepted");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
