import { expect, test } from "bun:test";
import { fixture } from "./project.fixture";
import { requestReviewCommand } from "./review-requests";
import { startWorkCommand } from "./start-work";

const home = { id: "home", project_id: "proj-1", root_path: "/project", execution_kind: "local" };

async function setup() {
  const f = await fixture();
  const created: { providerId: string; anchors: unknown[] }[] = [];
  const sessions: { workspaceId?: string; prompt?: string; anchors?: unknown[] }[] = [];
  f.ctx.workspaces.create = (async (input: { providerId: string; anchors: unknown[] }) => {
    created.push(input);
    if (input.providerId === "pstdio.worktree") throw new Error("Not a Git repository");
    return { ...home, id: "chosen" };
  }) as never;
  f.ctx.workspaces.getDefault = (async () => home) as never;
  const create = f.ctx.sessions.create;
  f.ctx.sessions.create = (async (input: (typeof sessions)[number]) => {
    sessions.push(input);
    return create(input as never);
  }) as never;
  return { ...f, created, sessions };
}

test("starts in the project folder when it cannot host a worktree and warns about unfinished prerequisites", async () => {
  const f = await setup();
  const prerequisite = await f.ticket("Prerequisite");
  const ticket = await f.ticket("Dependent", [prerequisite.id]);
  await requestReviewCommand.run(f.ctx, {
    ticket: prerequisite.id,
    title: "Pick a schema",
    instructions: "Choose one.",
    request: { kind: "task" },
  });

  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id });

  expect(f.created.map(({ providerId }) => providerId)).toEqual(["pstdio.worktree"]);
  expect(result.workspace.id).toBe("home");
  expect(result.session.workspace_id).toBe("home");
  expect(f.sessions[0]).toMatchObject({ workspaceId: "home", anchors: [expect.objectContaining({ id: ticket.id })] });
  expect(f.sessions[0]!.prompt).toContain(`${ticket.shorthand} home`);
  expect(result.warnings).toEqual([
    expect.objectContaining({ ticket: prerequisite.shorthand, reason: "not-completed" }),
    expect.objectContaining({ reason: "open-request" }),
  ]);
});

test("uses a chosen provider and starts without warnings when the ticket is ready", async () => {
  const f = await setup();
  const ticket = await f.ticket("Independent");
  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.folder" } });
  expect(f.created.map(({ providerId }) => providerId)).toEqual(["pstdio.folder"]);
  expect(result.workspace.id).toBe("chosen");
  expect(result.warnings).toEqual([]);
});

test("continues in an existing workspace of this project", async () => {
  const f = await setup();
  const ticket = await f.ticket("Follow-up");
  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "workspace-7" });
  expect(f.created).toEqual([]);
  expect(result.workspace.id).toBe("workspace-7");
  f.ctx.workspaces.get = (async () => ({ ...home, project_id: "other" })) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "elsewhere" })).rejects.toThrow(
    'Unknown workspace "elsewhere"',
  );
});
