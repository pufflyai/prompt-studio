import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCommandArgs } from "@pstdio/sdk/testing";
import { saveAmendment } from "./amendments";
import { conflictCommands } from "./conflict-commands";
import { conflictsFor } from "./conflicts";
import { decisionCommands as commands } from "./decision-commands";
import { hasAmendment } from "./decision-list";
import { tabProposal } from "./decisions";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { bookStorage } from "./records.fixture";
import { requestChanges } from "./request-changes";

async function fixture(root: string, build: () => unknown) {
  const run = async (input: { command: string[]; cwd?: string }) => {
    const result = Bun.spawnSync(input.command, { cwd: input.cwd ?? root });
    return { stdout: result.stdout.toString(), stderr: result.stderr.toString(), exitCode: result.exitCode };
  };
  const workspace = {
    id: "local",
    rootPath: root,
    providerState: "ready",
    executionKind: "local",
    capabilities: { files: "write" },
  };

  const [ctx] = makeCommandArgs({
    storage: bookStorage(),
    params: {},
    overrides: {
      invocation: { source: "dashboard" },
      commands: { execute: async () => ({ ok: true, value: build() }) } as never,
      process: { run },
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
  await mkdir(join(root, "documentation/requirement-book"), { recursive: true });
  await writeFile(join(root, BOOK_PATH), serializeBook(book));
  await writeFile(join(root, "view.canvas.tsx"), "export const Example = () => 'First'");
  for (const args of [
    ["init", "-b", "main"],
    ["add", "."],
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Book"],
  ]) {
    expect((await run({ command: ["git", ...args] })).exitCode).toBe(0);
  }
  return { ctx, book, workspace };
}

test("visual review binds the workspace, preview and decision version without editing the rule", async () => {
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
        proposal: { ...proposal, refs: ["RB 99.A.99"] },
      }),
    ).rejects.toThrow("Unknown rule");
    await expect(
      commands["decisions.capture"].run(ctx, {
        workspaceId: "local",
        idea: "Invalid audit",
        audit: { type: "propose", proposal: { ...proposal, refs: ["RB 99.A.99"] } } as never,
      }),
    ).rejects.toThrow();
    const item = await commands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "Narrow tabs", proposal });
    expect(item.id).toBe("IDEA-001");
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
    expect(after.rules).toEqual(book.rules);
    expect(after.amendments).toHaveLength(1);
    expect(hasAmendment(saved, after.amendments)).toBe(true);
    expect(hasAmendment(saved, [])).toBe(false);
    expect(after.amendments[0].operations).toEqual([
      { type: "AMEND", before: book.rules[0], after: { ...book.rules[0], statement: proposal.choice } },
    ]);
    expect(after.amendments[0].appliedRevision).toBeNull();
    for (const [index, title] of [
      [1, "Selected title"],
      [2, "Not selected"],
    ] as const) {
      const before = book.rules[index];
      await saveAmendment(ctx, {
        workspaceId: "local",
        title,
        reason: "Test",
        operations: [{ type: "AMEND", before, after: { ...before, title } }],
      });
    }
    const selected = (await readBook(ctx)).amendments
      .filter((a) => a.title !== "Not selected")
      .map(({ id, digest }) => ({ id, digest }));
    const calls: unknown[] = [];
    const requestContext = {
      ...ctx,
      sessions: {
        create: async (input: unknown) => {
          calls.push(input);
          return { id: "session", title: "Changes" };
        },
      },
      navigation: { open: (target: unknown) => calls.push(target) },
    } as unknown as typeof ctx;
    const request = (changes: typeof selected) => requestChanges.run(requestContext, { workspaceId: "local", changes });
    expect(selected).toHaveLength(2);
    await expect(requestChanges.run(requestContext, { workspaceId: "other", changes: selected })).rejects.toThrow();
    await expect(request([])).rejects.toThrow();
    await expect(request([{ ...selected[0], digest: "old" }])).rejects.toThrow();
    await expect(request([selected[0], selected[0]])).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await request(selected);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ workspaceId: "local" });
    const prompt = JSON.stringify(calls[0]);
    for (const change of selected) expect(prompt).toContain(change.digest);
    expect(prompt).toContain("Selected title");
    expect(prompt).not.toContain("Not selected");
    expect(calls[1]).toMatchObject({ kind: "panel", resource: { id: "session" } });
    expect((await readBook(ctx)).rules).toEqual(book.rules);
    const discard = { ...key, version: saved.history.length, change: { type: "discard-alternative" as const } };
    await commands["decisions.change"].run(ctx, discard);
    const updated = (await readBook(ctx)).decisions[0];
    expect(updated.proposal?.alternative).toBeUndefined();
    expect(updated.history[0].proposal?.alternative).toEqual(proposal.alternative);
    await expect(commands["decisions.change"].run(ctx, discard)).rejects.toThrow("Refresh");
    expect((await readBook(ctx, { query: "D-001" })).decisions[0].id).toBe(item.id);
    const second = await commands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "Another choice" });
    expect(second.id).toBe("IDEA-002");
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
      proposal: { ...proposal, canvas: "moved/sub/view.canvas.tsx" },
    });
    built = { status: "ready", canvas: { ...canvas, id: "old/view.canvas.tsx" } };
    await expect(commands["decisions.preview"].run(ctx, { ...key, id: moved.id })).rejects.toThrow("Canvas build");
    built = { status: "ready", canvas: { ...canvas, id: "original/view.canvas.tsx" } };
    const movedPreview = await commands["decisions.preview"].run(ctx, { ...key, id: moved.id });
    expect(movedPreview.path).toBe("moved/sub/view.canvas.tsx");
    expect(movedPreview.resourceId).toBe("original/view.canvas.tsx");
    const stage = (id: string, version = 0, alternative = false, bookDigest = current.bookDigest) =>
      commands["decisions.stage-discard"].run(ctx, { id, workspaceId: "local", version, alternative, bookDigest });
    await expect(stage(book.rules[0].ref, 0, false, "stale")).rejects.toThrow("changed");
    await stage(book.rules[0].ref);
    await stage(book.rules[0].ref);
    await expect(stage(book.rules[0].ref, 0, true)).rejects.toThrow("overlap");
    await stage(second.id);
    await stage(moved.id, 1, true);
    const pending = await readBook(ctx);
    const removals = pending.amendments.filter((a) => a.operations.some((op) => op.type === "REMOVE"));
    expect(removals).toHaveLength(1);
    expect(removals[0].operations[1].after?.related).toEqual([]);
    expect(pending.rules).toEqual(book.rules);
    expect(pending.discards).toHaveLength(2);
    expect(pending.decisions.find((i) => i.id === second.id)?.stage).toBe("idea");
    expect(pending.decisions.find((i) => i.id === moved.id)?.proposal?.alternative).toBe(proposal.alternative);
    await request([...removals, ...pending.discards]);
    expect(JSON.stringify(calls[2])).toContain("discard-alternative");
    const apply = (entry: (typeof pending.discards)[number]) =>
      commands["decisions.change"].run(ctx, { workspaceId: "local", expectedDigest: entry.digest, ...entry.local });
    await apply(pending.discards.find((d) => d.local.id === second.id)!);
    expect((await readBook(ctx)).discards).toHaveLength(1);
    await expect(request(pending.discards)).rejects.toThrow("current");
    const local = (await readBook(ctx)).discards[0];
    const undo = () => commands["decisions.withdraw"].run(ctx, { ...key, id: moved.id, digest: local.digest });
    await undo();
    expect((await readBook(ctx)).discards).toHaveLength(0);
    await expect(apply(local)).rejects.toThrow("changed");
    await stage(moved.id, 1);
    await expect(apply(local)).rejects.toThrow("changed");
    await expect(undo()).rejects.toThrow("changed");
    await expect(request([local])).rejects.toThrow("current");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
