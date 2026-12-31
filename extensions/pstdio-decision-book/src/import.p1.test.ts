import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { bookCommands } from "./import";
import { bookFixture } from "./model.fixture";
import { readRepository, writeRepository } from "./repository";

test("bulk import refuses stale writes and reused references", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-import-"));
  const project = join(root, "project");
  try {
    await mkdir(project, { recursive: true });
    const workspace = {
      id: "working",
      rootPath: project,
      providerState: "ready",
      executionKind: "local",
      capabilities: { files: "write" },
    };
    let incoming = bookFixture();
    const [ctx] = makeCommandArgs({
      storage: createMemoryStorage(),
      params: {},
      overrides: {
        extensionId: "pstdio.decision-book",
        workspaces: {
          get: async () => workspace,
        } as never,
        extensionFiles: {
          readText: async () => JSON.stringify(incoming),
        } as never,
      },
    });
    const input = { workspaceId: "working", path: "imports/book.json", expectedDigest: "missing" };
    expect(await bookCommands["book.import"].run(ctx, input)).toMatchObject({ chapters: 2, rules: 3 });
    expect((await readRepository(ctx, "working")).book?.rules).toHaveLength(3);
    await expect(bookCommands["book.import"].run(ctx, input)).rejects.toThrow("changed");
    const dated = await readRepository(ctx, "working");
    const { proposedAt } = dated.book!.rules[0];
    expect(proposedAt).toBeTruthy();
    await bookCommands["book.import"].run(ctx, { ...input, expectedDigest: dated.digest });
    expect((await readRepository(ctx, "working")).book?.rules[0]).toMatchObject({ proposedAt, acceptedAt: proposedAt });
    const prior = await readRepository(ctx, "working");
    const retired = { ...incoming, rules: incoming.rules.slice(1), retired: [incoming.rules[0].ref] };
    await writeRepository(ctx, "working", prior.content, retired);
    const current = await readRepository(ctx, "working");
    await expect(bookCommands["book.import"].run(ctx, { ...input, expectedDigest: current.digest })).rejects.toThrow(
      "retired",
    );
    incoming = { ...retired, rules: [] };
    await expect(bookCommands["book.import"].run(ctx, { ...input, expectedDigest: current.digest })).rejects.toThrow(
      "retired",
    );
    incoming = { ...retired, rules: [], retired: [...retired.retired, ...retired.rules.map((rule) => rule.ref)] };
    expect(await bookCommands["book.import"].run(ctx, { ...input, expectedDigest: current.digest })).toMatchObject({
      rules: 0,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
