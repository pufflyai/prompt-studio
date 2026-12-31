import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ViewContribution } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import extension from "../extension";
import { bookTitle } from "./book-presentation";
import { advance } from "./decisions";
import { tabExample } from "./tabs.fixture";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { saveRecord } from "./records";
import { resourceContributions } from "./resources";

test("book review retains current labels and stored history without separate review lists", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-navigation-"));
  try {
    await mkdir(join(root, "docs/decision-book"), { recursive: true });
    const book = bookFixture();
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    const storage = createMemoryStorage();
    const workspace = {
      id: "workspace",
      rootPath: root,
      providerState: "ready",
      executionKind: "local",
      capabilities: { files: "write" },
    };
    const [ctx] = makeCommandArgs({
      storage,
      params: {},
      overrides: {
        projectId: "project",
        workspaces: { getDefault: async () => workspace, list: async () => [workspace] } as never,
      },
    });
    const resolver = resourceContributions.find((item) => item.kind.id === "rule")!.resolve;
    const approved = advance(tabExample("D-001", "workspace"), {
      type: "approve",
      preview: "example",
      replace: true,
    });
    await saveRecord(storage, "decision", advance(approved, { type: "submit", revision: "test", evidence: "Sample" }));
    const data = await readBook(ctx);
    expect(resourceContributions.map(({ kind }) => kind.id)).toEqual([
      "idea",
      "decision",
      "rule",
      "chapter",
      "guideline",
    ]);
    expect(data.decisions.slice(1).map((item) => item.id)).toEqual(book.rules.map((rule) => rule.ref));
    const decision = resourceContributions.find((c) => c.kind.id === "decision")!;
    const idea = resourceContributions.find((c) => c.kind.id === "idea")!;
    const ref = book.rules[0].ref;
    await saveRecord(storage, "decision", { ...approved, id: "D-004", idea: `Clarify ${ref} in D-001` });
    const exact = await decision.search.query(ctx, { query: ref.toLowerCase(), limit: 1 } as never);
    expect(exact.items.map((item) => item.id)).toEqual([ref]);
    const matches = await decision.search.query(ctx, { query: "Preserve user work", limit: 10 } as never);
    expect(matches.items.map((item) => item.id)).toEqual(book.rules.map((rule) => rule.ref));
    expect(matches.items[0].target).toMatchObject({
      kind: "panel",
      open: "preview",
      panel: { kind: "placement", id: "decision" },
      resource: { type: "decision", id: ref },
    });
    const views: readonly ViewContribution[] = extension.views;
    for (const id of ["book", "book-panel"]) {
      const bookView = views.find((v) => v.id === id);
      expect(bookView).toBeDefined();
      expect(bookView).not.toHaveProperty("content");
    }
    expect((await decision.resolve.run(ctx, { reference: ref }))?.label).toContain(book.rules[0].title);
    expect((await decision.resolve.run(ctx, { reference: approved.id }))?.label).toContain("D-001");
    expect((await idea.resolve.run(ctx, { reference: approved.id }))?.label).toContain("D-001");
    expect((await idea.resolve.run(ctx, { reference: ref }))?.label).toContain(book.rules[0].title);
    expect(
      (
        await bookTitle.query!(ctx, {
          renderer: { resource: { type: "idea", id: approved.id }, pageParams: {} },
        } as never)
      ).label,
    ).toContain("D-001");
    await saveRecord(storage, "decision", tabExample("D-002", "workspace"));
    await saveRecord(storage, "decision", tabExample("D-003", "other"));
    const ideas = await idea.search.query(ctx, { query: "every tab", limit: 10 } as never);
    expect(ideas.items.map((item) => item.id)).toEqual(["D-002"]);
    expect(ideas.items[0].target).toMatchObject({
      kind: "panel",
      open: "preview",
      resource: { type: "idea", id: "D-002" },
    });
    expect(
      (
        await bookTitle.query!(ctx, {
          renderer: { resource: { type: "idea", id: "IDEA-002" }, pageParams: {} },
        } as never)
      ).label,
    ).toContain("IDEA-002");
    const first = await resolver.run(ctx, { reference: book.rules[0].ref });
    expect(first?.label).toBe(book.rules[0].title);
    const presentation = await bookTitle.query!(ctx, {
      renderer: { resource: { type: "rule", id: book.rules[0].ref }, pageParams: {} },
    } as never);
    expect(presentation.menu).toBeUndefined();
    expect(presentation.label).toBe(`${book.rules[0].ref} ${book.rules[0].title}`);
    book.rules[0].title = "Changed on disk";
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    expect((await resolver.run(ctx, { reference: book.rules[0].ref }))?.label).toBe("Changed on disk");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
