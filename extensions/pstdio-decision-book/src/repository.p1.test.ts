import { expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { commands } from "./commands";
import { bookCommands } from "./import";
import { BOOK_PATH, parseBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { amendmentDigest } from "./records";
import { readProjectText, readRepository, writeRepository } from "./repository";

test("a plain project folder supports the whole book workflow without starting a process", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-folder-"));
  const file = join(root, BOOK_PATH);
  const workspace = {
    id: "default",
    rootPath: root,
    providerState: "ready",
    executionKind: "local",
    capabilities: { files: "write" },
    isDefault: true,
  };
  const incoming = { ...bookFixture(), retired: ["D-099"] };
  const [ctx] = makeCommandArgs({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      process: {
        run: async () => {
          throw new Error("The book must not start a process.");
        },
      } as never,
      workspaces: { get: async () => workspace, getDefault: async () => workspace } as never,
      extensionFiles: { readText: async () => JSON.stringify(incoming) } as never,
    },
  });
  const saved = async () => parseBook(await readFile(file, "utf8"));
  const digest = async () => (await commands["book.digest"].run(ctx, { workspaceId: "default" })).digest;
  try {
    expect((await readBook(ctx)).exists).toBe(false);
    expect(await digest()).toBe("missing");
    await commands.initialize.run(ctx, { title: "Mission" } as never);
    expect((await saved()).chapters).toHaveLength(1);

    await bookCommands["book.import"].run(ctx, { path: "imports/book.json", expectedDigest: await digest() } as never);
    const imported = await readBook(ctx);
    expect(imported.rules).toMatchObject(incoming.rules);
    expect(await digest()).toBe(imported.bookDigest);

    const amendment = await commands["amendments.create"].run(ctx, {
      title: "Remove rule",
      reason: "No longer required",
      operations: [{ type: "REMOVE", before: imported.rules[0], after: null }],
    } as never);
    await commands["amendments.apply"].run(ctx, { id: amendment.id, expectedDigest: amendmentDigest(amendment) });
    expect((await saved()).retired).toContain(incoming.rules[0].ref);
    expect(await digest()).not.toBe(imported.bookDigest);

    const { content } = await readRepository(ctx);
    await writeFile(file, `${content}\n`);
    await expect(writeRepository(ctx, "default", content, bookFixture())).rejects.toThrow("changed");
    expect(await readFile(file, "utf8")).toBe(`${content}\n`);
    expect(await readdir(dirname(file))).toEqual(["book.json"]);

    expect(await readProjectText(root, "missing.txt")).toBeNull();
    await expect(readProjectText(root, "../outside.txt")).rejects.toThrow("inside the project");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
