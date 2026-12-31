import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { amendmentCommands } from "./amendments";
import { conflictCommands } from "./conflict-commands";
import { conflictsFor } from "./conflicts";
import { decisionCommands as commands } from "./decision-commands";
import { bookGroups, decisionId } from "./decision-list";
import { capture, precedents } from "./decisions";
import { tabProposal } from "./tabs.fixture";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { amendmentDigest, saveRecord } from "./records";
import { readRepository } from "./repository";

async function fixture(root: string, build: () => unknown) {
  const workspace = {
    id: "local",
    rootPath: root,
    providerState: "ready",
    executionKind: "local",
    capabilities: { files: "write" },
  };

  const [ctx] = makeCommandArgs({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      invocation: { source: "dashboard" },
      commands: { execute: async () => ({ ok: true, value: build() }) } as never,
      workspaces: {
        get: async () => workspace,
        getDefault: async () => workspace,
        list: async () => [workspace],
      } as never,
    },
  });
  const book = bookFixture();
  Object.assign(book.rules[0], { alternative: "Other option" });
  book.rules[1].related.push(book.rules[0].ref);
  await mkdir(join(root, "docs/decision-book"), { recursive: true });
  await writeFile(join(root, BOOK_PATH), serializeBook(book));
  await writeFile(join(root, "view.canvas.tsx"), "export const Example = () => 'First'");
  return { ctx, book, workspace };
}

test("a workspace ID cannot shadow or discard a repository rule", async () => {
  const root = await mkdtemp(join(tmpdir(), "decision-book-"));
  try {
    const { ctx } = await fixture(root, () => null);
    const { bookDigest } = await readBook(ctx);
    await saveRecord(ctx.storage, "decision", capture("D-011", "local", "Different idea"));
    await expect(readBook(ctx, { query: "Different idea" })).rejects.toThrow("D-011");
    const key = { workspaceId: "local", id: "D-011", version: 0 };
    await expect(commands["decisions.discard"].run(ctx, { ...key, bookDigest, alternative: false })).rejects.toThrow("D-011");
    await expect(commands["decisions.change"].run(ctx, { ...key, change: { type: "discard" } })).rejects.toThrow("D-011");
    expect((await readRepository(ctx)).digest).toBe(bookDigest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a workspace decision can sit under Extensions while its linked rule stays in Core", async () => {
  const root = await mkdtemp(join(tmpdir(), "decision-book-"));
  try {
    const { ctx, book } = await fixture(root, () => null);
    const ref = book.rules[0].ref;
    const proposal = {
      ...tabProposal,
      ref: "IDEA-011",
      domain: "Extension connections",
      category: "Architecture" as const,
      canvas: "",
      conflict: "",
    };
    const item = await commands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "Accounts", proposal });
    expect(item).toMatchObject({ displayId: "IDEA-014", category: "Unassigned" });
    const key = { workspaceId: "local", id: item.displayId };
    const change = commands["decisions.change"].run;
    const accepted = await change(ctx, { ...key, version: 1, change: { type: "approve" } });
    expect(accepted.displayId).toBe("D-014");
    const move = { ...key, version: 2, change: { type: "group", group: "Extensions" } as const };
    await change(ctx, move);
    await expect(change(ctx, move)).rejects.toThrow("Refresh");
    const { decisions } = await readBook(ctx);
    const [row] = decisions;
    expect(decisionId(row)).toBe("D-014");
    expect(row.proposal?.ref).toBe(ref);
    expect(row.proposal).toEqual(accepted.proposal);
    expect(precedents([row], ref)).toEqual(precedents([accepted], ref));
    expect(bookGroups(decisions, "Hierarchy").map(({ area, label }) => [area, label])).toEqual([
      ["Core", "Workspaces"],
      ["Extensions", "Extension connections"],
    ]);
    expect(bookGroups([row], "Domain")[0].area).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("visual review binds the workspace, preview and decision version, then accepting and discarding apply at once", async () => {
  const root = await mkdtemp(join(tmpdir(), "decision-book-"));
  try {
    let built: unknown = { status: "missing" };
    const { ctx, book, workspace } = await fixture(root, () => built);
    const proposal = {
      ...tabProposal,
      ref: book.rules[0].ref,
      conflict: book.rules[0].statement,
      canvas: "view.canvas.tsx",
    };
    await expect(
      commands["decisions.capture"].run(ctx, {
        workspaceId: "local",
        idea: "Invalid linked rule",
        proposal: { ...proposal, refs: ["D-999"] },
      }),
    ).rejects.toThrow("Unknown rule");
    await expect(
      commands["decisions.capture"].run(ctx, {
        workspaceId: "local",
        idea: "Invalid audit",
        audit: { type: "propose", proposal: { ...proposal, refs: ["D-999"] } } as never,
      }),
    ).rejects.toThrow();
    const item = await commands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "Narrow tabs", proposal });
    expect(item.id).toBe("D-014");
    const key = { workspaceId: "local", id: item.id, version: 1 };
    const inspect = () => commands["decisions.preview"].run(ctx, key);
    await expect(inspect()).rejects.toThrow("Canvas build");
    const frame = { preview: { revision: "v1" } };
    const canvas = { id: proposal.canvas, items: [frame] };
    for (const invalid of [{ id: "fallback.canvas.tsx" }, { items: [] }, { error: "Build failed" }]) {
      built = { status: "ready", canvas: { ...canvas, ...invalid } };
      await expect(inspect()).rejects.toThrow("Canvas build");
    }
    built = { status: "ready", canvas };
    await expect(
      commands["decisions.preview"].run(
        { ...ctx, workspaces: { ...ctx.workspaces, getDefault: async () => ({ ...workspace, id: "other" }) } as never },
        key,
      ),
    ).rejects.toThrow("workspace");
    const { preview } = await inspect();
    const approve = { ...key, change: { type: "approve" as const, replace: true, draftAmendment: true, preview } };
    await expect(commands["decisions.change"].run({ ...ctx, invocation: { source: "cli" } }, approve)).rejects.toThrow(
      "dashboard",
    );
    await expect(commands["decisions.change"].run(ctx, { ...approve, workspaceId: "another" })).rejects.toThrow(
      "unavailable",
    );
    frame.preview.revision = "v2";
    await expect(commands["decisions.change"].run(ctx, approve)).rejects.toThrow("Canvas changed");
    frame.preview.revision = "v1";
    await writeFile(join(root, proposal.canvas), "export const Example = () => 'Revised'");
    await expect(commands["decisions.change"].run(ctx, approve)).rejects.toThrow("Canvas changed");
    expect((await readBook(ctx)).amendments).toHaveLength(0);
    approve.change.preview = (await inspect()).preview;
    const saved = await commands["decisions.change"].run(ctx, approve);
    expect(saved.stage).toBe("accepted");
    await expect(commands["decisions.change"].run(ctx, approve)).rejects.toThrow("Refresh");
    const after = await readBook(ctx);
    expect(after.decisions[0].history).toHaveLength(2);
    expect(after.rules).toEqual([{ ...book.rules[0], statement: proposal.choice }, ...book.rules.slice(1)]);
    expect(after.amendments).toHaveLength(1);
    expect(after.amendments[0].operations).toEqual([
      { type: "AMEND", before: book.rules[0], after: { ...book.rules[0], statement: proposal.choice } },
    ]);
    expect(after.amendments[0].appliedRevision).toBe(after.bookDigest);
    const discard = { ...key, version: saved.history.length, change: { type: "discard-alternative" as const } };
    await commands["decisions.change"].run(ctx, discard);
    const updated = (await readBook(ctx)).decisions[0];
    expect(updated.proposal?.alternative).toBeUndefined();
    expect(updated.history[0].proposal?.alternative).toEqual(proposal.alternative);
    await expect(commands["decisions.change"].run(ctx, discard)).rejects.toThrow("Refresh");
    expect((await readBook(ctx, { query: "D-014" })).decisions[0].id).toBe(item.id);
    const second = await commands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "Another choice" });
    expect(second.id).toBe("D-015");
    const report = (decision: string, other?: string) =>
      conflictCommands["conflicts.report"].run(ctx, {
        workspaceId: "local",
        decision,
        other,
        evidence: "Unexpected result",
      });
    await expect(report(second.id)).rejects.toThrow("accepted");
    await expect(report(saved.id, second.id)).rejects.toThrow("accepted");
    const issue = await report(book.rules[0].ref);
    const pair = await report(book.rules[0].ref, saved.id);
    const current = await readBook(ctx);
    expect(conflictsFor(current.decisions, current.reports).get(book.rules[0].ref)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ report: issue.id }),
        expect.objectContaining({ other: expect.objectContaining({ id: saved.id }), report: pair.id }),
      ]),
    );
    await conflictCommands["conflicts.resolve"].run(ctx, { workspaceId: "local", id: issue.id });
    expect((await readBook(ctx)).reports.map((r) => r.id)).toEqual([pair.id]);
    expect((await readBook(ctx, { query: "narrow tabs" })).decisions).toHaveLength(1);

    await mkdir(join(root, ".canvas"));
    await mkdir(join(root, "moved/sub"), { recursive: true });
    await writeFile(join(root, ".canvas/ids.json"), JSON.stringify({ "moved/": "old/", "moved/sub/": "original/" }));
    await writeFile(join(root, "moved/sub/view.canvas.tsx"), "export const Example = () => 'Moved'");
    const moved = await commands["decisions.capture"].run(ctx, {
      workspaceId: "local",
      idea: "Moved design",
      proposal: { ...proposal, conflict: "", canvas: "moved/sub/view.canvas.tsx" },
    });
    built = { status: "ready", canvas: { ...canvas, id: "old/view.canvas.tsx" } };
    await expect(commands["decisions.preview"].run(ctx, { ...key, id: moved.id })).rejects.toThrow("Canvas build");
    built = { status: "ready", canvas: { ...canvas, id: "original/view.canvas.tsx" } };
    const movedPreview = await commands["decisions.preview"].run(ctx, { ...key, id: moved.id });
    expect(movedPreview.path).toBe("moved/sub/view.canvas.tsx");
    expect(movedPreview.resourceId).toBe("original/view.canvas.tsx");
    const remove = async (id: string, version = 0, alternative = false, bookDigest?: string) =>
      commands["decisions.discard"].run(ctx, {
        id,
        workspaceId: "local",
        version,
        alternative,
        bookDigest: bookDigest ?? (await readBook(ctx)).bookDigest,
      });
    const { ref } = book.rules[0];
    await expect(remove(ref, 0, false, "stale")).rejects.toThrow("changed");
    await remove(ref, 0, true);
    expect((await readBook(ctx)).rules[0].alternative).toBeUndefined();
    await expect(remove(ref, 0, true)).rejects.toThrow("No alternative");
    await remove(ref);
    const removed = await readBook(ctx);
    expect(removed.rules.map((rule) => rule.ref)).not.toContain(ref);
    expect(removed.rules[0].related).toEqual([]);
    expect(removed.retired).toContain(ref);
    expect(removed.amendments).toHaveLength(3);
    expect(removed.amendments.every((a) => a.appliedRevision)).toBe(true);
    await expect(remove(second.id, 5)).rejects.toThrow("Refresh");
    await remove(second.id);
    await remove(moved.id, 1, true);
    const { decisions } = await readBook(ctx);
    expect(decisions.find((i) => i.id === second.id)?.stage).toBe("discarded");
    expect(decisions.find((i) => i.id === moved.id)?.proposal?.alternative).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("accepting a proposed rule changes only its status and date and records the change", async () => {
  const root = await mkdtemp(join(tmpdir(), "decision-accept-"));
  try {
    const { ctx, book } = await fixture(root, () => undefined);
    Object.assign(book.rules[1], { status: "proposed" });
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    const { ref } = book.rules[1];
    const accept = async (id: string, bookDigest?: string) =>
      commands["decisions.accept"].run(ctx, {
        id,
        workspaceId: "local",
        bookDigest: bookDigest ?? (await readBook(ctx)).bookDigest!,
      });
    const before = await readBook(ctx);
    expect(before.decisions.find((item) => item.id === ref)?.stage).toBe("idea");
    await expect(accept(ref, "stale")).rejects.toThrow("changed");
    await expect(accept("D-999")).rejects.toThrow("Unknown rule");
    await expect(accept(book.rules[0].ref)).rejects.toThrow("already accepted");
    expect((await readBook(ctx)).amendments).toHaveLength(0);
    await accept(ref);
    const after = await readBook(ctx);
    const acceptedAt = expect.any(String);
    expect(after.rules).toEqual(
      before.rules.map((r) => (r.ref === ref ? { ...r, status: "accepted", acceptedAt } : r)),
    );
    expect(after.decisions.find((item) => item.id === ref)?.stage).toBe("accepted");
    expect(after.amendments).toHaveLength(1);
    expect(after.amendments[0].appliedRevision).toBe(after.bookDigest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("two people accepting the same rule at the same time leave no unfinished change", async () => {
  const root = await mkdtemp(join(tmpdir(), "decision-both-"));
  try {
    const { ctx, book } = await fixture(root, () => undefined);
    Object.assign(book.rules[1], { status: "proposed" });
    await writeFile(join(root, BOOK_PATH), serializeBook(book));
    const { bookDigest } = await readBook(ctx);
    const params = { id: book.rules[1].ref, workspaceId: "local", bookDigest };
    const accept = async () => commands["decisions.accept"].run(ctx, params);
    const { commit } = ctx.storage.records;
    // The second person starts at every possible moment of the first acceptance.
    for (const moment of [1, 2, 3]) {
      await writeFile(join(root, BOOK_PATH), serializeBook(book));
      let commits = 0;
      let second: Promise<unknown> | undefined;
      ctx.storage.records.commit = async (group) => {
        commits += 1;
        if (commits === moment) second = accept().catch(() => {});
        return commit(group);
      };
      await accept().catch(() => {});
      await second;
      ctx.storage.records.commit = commit;
      const { rules, amendments } = await readBook(ctx);
      expect(rules[1].status).toBe("accepted");
      const { id, ...change } = amendments[0];
      const { appliedRevision } = await amendmentCommands["amendments.apply"].run(ctx, {
        id,
        expectedDigest: amendmentDigest({ id, ...change }),
      });
      expect(appliedRevision).toBeTruthy();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
