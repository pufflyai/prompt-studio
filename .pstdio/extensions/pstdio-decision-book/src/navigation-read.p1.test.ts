import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ViewContribution } from "@pstdio/sdk/extensions";
import { makeCommandArgs } from "@pstdio/sdk/testing";
import extension from "../extension";
import { amendmentCommands } from "./amendments";
import { bookTitle } from "./book-presentation";
import { advance, tabExample } from "./decisions";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { readRecord, saveRecord } from "./records";
import { bookStorage } from "./records.fixture";
import { statusRecordedAt } from "./repository";
import { resourceContributions } from "./resources";

test("book review retains current labels and stored history without separate review lists", async () => {
  const root = await mkdtemp(join(tmpdir(), "book-navigation-"));
  try {
    const commands: string[][] = [];
    const run = async (input: { command: string[]; cwd?: string }) => {
      commands.push(input.command);
      const process = Bun.spawn(input.command, { cwd: input.cwd, stdout: "pipe", stderr: "pipe" });
      return {
        stdout: await new Response(process.stdout).text(),
        stderr: await new Response(process.stderr).text(),
        exitCode: await process.exited,
      };
    };
    await run({ command: ["git", "init", "-b", "main"], cwd: root });
    await mkdir(join(root, "documentation/requirement-book"), { recursive: true });
    const book = bookFixture();
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    await run({ command: ["git", "add", "."], cwd: root });
    await run({
      command: ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Book"],
      cwd: root,
    });
    const storage = bookStorage();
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
        process: { run },
        workspaces: { getDefault: async () => workspace, list: async () => [workspace] } as never,
      },
    });
    const recorded = (await run({ command: ["git", "log", "-1", "--format=%ct"], cwd: root })).stdout;
    const at = () => statusRecordedAt(ctx, root, book.rules[0].ref, "accepted");
    expect(await at()).toEqual(new Date(Number(recorded) * 1000).toISOString());
    await writeFile(join(root, BOOK_PATH), serializeBook(book).replace('"accepted"', '"proposed"'));
    expect(await at()).toBeNull();
    expect(await statusRecordedAt(ctx, root, book.rules[0].ref, "proposed")).toBeNull();
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    const resolver = resourceContributions.find((item) => item.kind.id === "requirement")!.resolve;
    await saveRecord(storage, "finding", {
      id: "manual",
      workspaceId: "workspace",
      title: "Review mismatch",
      kind: "potential-conflict",
      explanation: "Needs review",
      requirements: [book.rules[0].ref],
      observations: ["archived-observation"],
      evidence: ["archived-result.log"],
      resolved: false,
      updatedAt: "now",
    });
    const approved = advance(tabExample("IDEA-001", "workspace"), {
      type: "approve",
      preview: "example",
      replace: true,
    });
    await saveRecord(storage, "decision", advance(approved, { type: "submit", revision: "test", evidence: "Sample" }));
    const data = await readBook(ctx);
    expect(data).not.toHaveProperty("findings");
    expect(data).not.toHaveProperty("suggestions");
    expect(resourceContributions.map(({ kind }) => kind.id)).toEqual(["idea", "decision", "requirement", "chapter"]);
    expect(data.decisions.slice(1).map((item) => item.id)).toEqual(book.rules.map((rule) => rule.ref));
    const decision = resourceContributions.find((c) => c.kind.id === "decision")!;
    const idea = resourceContributions.find((c) => c.kind.id === "idea")!;
    const ref = book.rules[0].ref;
    await saveRecord(storage, "decision", { ...approved, id: "IDEA-004", idea: `Clarify ${ref} in D-001` });
    await saveRecord(storage, "draft", { id: "workspace-1", workspaceId: "workspace", chapter: 1, values: {} });
    const [draft] = (await storage.records.query({ kind: "draft", limit: 1 })).rows;
    const read = storage.assets.read;
    storage.assets.read = async (asset) => {
      if (asset.sha256 === (draft.value.$asset as { sha256: string }).sha256)
        throw new Error("Navigation opened a draft.");
      return read(asset);
    };
    const exact = await decision.search.query(ctx, { query: ref.toLowerCase(), limit: 1 } as never);
    storage.assets.read = read;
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
    const decisionPanel = views.find((v) => v.id === "book-panel")?.content?.find((c) => c.kind === "live");
    expect(views.find((v) => v.id === "book")).not.toHaveProperty("content");
    if (!decisionPanel?.query) throw new Error("Missing book content");
    const panelTab = await decisionPanel.query!(ctx, {
      renderer: { resource: { type: "decision", id: ref }, pageParams: {} },
    } as never);
    expect(panelTab.content?.[0].rows[0]).toMatchObject({
      label: "Open as page",
      action: { kind: "page", page: { id: "decision" }, parent: { page: { id: "book" } }, resource: { id: ref } },
    });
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
    await saveRecord(storage, "decision", tabExample("IDEA-002", "workspace"));
    await saveRecord(storage, "decision", tabExample("IDEA-003", "other"));
    const ideas = await idea.search.query(ctx, { query: "every tab", limit: 10 } as never);
    expect(ideas.items.map((item) => item.id)).toEqual(["IDEA-002"]);
    expect(ideas.items[0].target).toMatchObject({
      kind: "panel",
      open: "pin",
      resource: { type: "idea", id: "IDEA-002" },
    });
    const ideaTab = await decisionPanel.query!(ctx, {
      renderer: { resource: { type: "idea", id: "IDEA-002" } },
    } as never);
    expect(ideaTab.content?.[0].rows[0]).toMatchObject({
      action: { page: { id: "idea" }, resource: { type: "idea", id: "IDEA-002" } },
    });
    expect(
      (
        await bookTitle.query!(ctx, {
          renderer: { resource: { type: "idea", id: "IDEA-002" }, pageParams: {} },
        } as never)
      ).label,
    ).toContain("IDEA-002");
    expect((await readRecord<{ evidence: string[] }>(storage, "finding", "manual")).value?.evidence).toEqual([
      "archived-result.log",
    ]);
    const operations = [
      { type: "AMEND" as const, before: book.rules[0], after: { ...book.rules[0], title: "Proposed" } },
    ];
    await saveRecord(storage, "suggestion", {
      id: "prior",
      workspaceId: "workspace",
      title: "Prior",
      reason: "Prior",
      baseRevision: "prior",
      operations,
      evidence: ["archived-result.log"],
      reviewedDigest: null,
      appliedRevision: null,
      createdAt: "now",
      updatedAt: "now",
    });
    await amendmentCommands["amendments.create"].run(ctx, {
      id: "prior",
      title: "Revised",
      reason: "Revise intent",
      operations,
    });
    expect((await readRecord<{ evidence: string[] }>(storage, "suggestion", "prior")).value?.evidence).toEqual([
      "archived-result.log",
    ]);
    commands.length = 0;
    const first = await resolver.run(ctx, { reference: book.rules[0].ref });
    expect(first?.label).toBe(book.rules[0].title);
    const presentation = await bookTitle.query!(ctx, {
      renderer: { resource: { type: "requirement", id: book.rules[0].ref }, pageParams: {} },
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
