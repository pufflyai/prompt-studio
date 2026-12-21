import { expect, test } from "bun:test";
import { workspaceTicketLinks } from "../data/linked-workspaces";
import { fixture } from "./project.fixture";
import { requestReviewCommand } from "./review-requests";
import { startWorkCommand } from "./start-work";

const home = {
  id: "home",
  project_id: "proj-1",
  root_path: "/project",
  execution_kind: "local",
  provider_id: "pstdio.root",
};
const homeRef = { type: "workspace", id: "home", extensionId: "pstdio", projectId: "proj-1" };
const promptTemplate = new URL("../../templates/prompts/implement-ticket.prompt.md", import.meta.url);

async function setup({ worktrees = false } = {}) {
  const f = await fixture();
  const created: { providerId: string; anchors: unknown[] }[] = [];
  const sessions: { title?: string; workspaceId?: string; prompt?: string; anchors?: unknown[] }[] = [];
  f.ctx.workspaces.listProviders = (async () =>
    worktrees ? [{ id: "pstdio.worktree", label: "Git worktree", params: {} }] : []) as never;
  f.ctx.workspaces.create = (async (input: { providerId: string; anchors: unknown[] }) => {
    created.push(input);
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

const linkedTicketIds = async (f: Awaited<ReturnType<typeof setup>>, workspaceId: string) => {
  const ids: string[] = [];
  for await (const ref of workspaceTicketLinks(f.ctx, workspaceId)) ids.push(ref.id);
  return ids;
};

test("starts in the project folder when it cannot host a worktree, links it and warns about unfinished prerequisites", async () => {
  const f = await setup();
  f.ctx.packageFiles.readText = () => Bun.file(promptTemplate).text();
  const prerequisite = await f.ticket("Prerequisite");
  const ticket = await f.ticket("Dependent", [prerequisite.id]);
  await requestReviewCommand.run(f.ctx, {
    ticket: prerequisite.id,
    title: "Pick a schema",
    instructions: "Choose one.",
    request: { kind: "task" },
  });

  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id });

  expect(f.created).toEqual([]);
  expect(result.workspace.id).toBe("home");
  expect(result.session.workspace_id).toBe("home");
  expect(f.sessions[0]).toMatchObject({
    title: `Implement: (${ticket.shorthand}) ${ticket.title}`,
    workspaceId: "home",
    anchors: [expect.objectContaining({ id: ticket.id })],
  });
  expect(await linkedTicketIds(f, "home")).toEqual([ticket.id]);
  expect(result.warnings).toEqual([
    expect.objectContaining({ ticket: prerequisite.shorthand, reason: "not-completed" }),
    expect.objectContaining({ reason: "open-request" }),
  ]);
  const prompt = f.sessions[0]!.prompt!;
  expect(prompt).toContain(`Implement ticket ${ticket.shorthand} in workspace home.`);
  for (const { message } of result.warnings) expect(prompt).toContain(`- ${message}`);
});

test("refuses the project folder while another session runs in it", async () => {
  const f = await setup();
  const ticket = await f.ticket("Shared folder");
  f.ctx.sessions.query = (async (input: { workspaceId?: string }) => ({
    items: input.workspaceId === "home" ? [{ id: "writer" }] : [],
    nextCursor: null,
  })) as never;
  const refusal = await Promise.resolve(startWorkCommand.run(f.ctx, { ticket: ticket.id })).catch((error) => error);
  expect(refusal).toMatchObject({
    message: expect.stringContaining("Another session is running in the project folder"),
    cause: { type: "reject", code: "project_folder_busy" },
  });
  expect(f.sessions).toEqual([]);
  f.ctx.sessions.query = (async () => ({ items: [], nextCursor: null })) as never;
  expect((await startWorkCommand.run(f.ctx, { ticket: ticket.id })).workspace.id).toBe("home");
});

test("creates a worktree when the project can host one and reports its failures", async () => {
  const f = await setup({ worktrees: true });
  const ticket = await f.ticket("Worktree");
  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id });
  expect(f.created.map(({ providerId }) => providerId)).toEqual(["pstdio.worktree"]);
  expect(result.workspace.id).toBe("chosen");

  f.ctx.workspaces.create = (async () => {
    throw new Error("ENOSPC: no space left on device");
  }) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id })).rejects.toThrow("ENOSPC");
  expect(f.sessions).toHaveLength(1);
});

test("reports a definite worktree launch refusal so it can be retried", async () => {
  const f = await setup({ worktrees: true });
  const ticket = await f.ticket("Worktree launch");
  const create = f.ctx.sessions.create;
  f.ctx.sessions.create = async () => {
    throw Object.assign(new Error("Harness unavailable"), { name: "SessionCreateRefused" });
  };
  const refusal = await Promise.resolve(startWorkCommand.run(f.ctx, { ticket: ticket.id })).catch((error) => error);
  expect(refusal).toMatchObject({ message: "Harness unavailable", cause: { type: "reject" } });
  f.ctx.sessions.create = create;
  expect((await startWorkCommand.run(f.ctx, { ticket: ticket.id })).session.workspace_id).toBe("chosen");
});

test("uses a chosen provider and starts without warnings when the ticket is ready", async () => {
  const f = await setup();
  const ticket = await f.ticket("Independent");
  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.folder" } });
  expect(f.created.map(({ providerId }) => providerId)).toEqual(["pstdio.folder"]);
  expect(result.workspace.id).toBe("chosen");
  expect(result.warnings).toEqual([]);
});

test("continues only in an existing workspace linked to the ticket", async () => {
  const f = await setup();
  const ticket = await f.ticket("Follow-up");
  const refusal = await Promise.resolve(
    startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "workspace-7" }),
  ).catch((error) => error);
  expect(refusal).toMatchObject({
    message: expect.stringContaining(`Workspace "workspace-7" is not linked to ${ticket.shorthand}`),
    cause: { type: "reject" },
  });
  await f.ctx.resources.addAnchors(
    { type: "workspace", id: "workspace-7", extensionId: "pstdio", projectId: "proj-1" },
    [{ type: "ticket", id: ticket.id, extensionId: f.ctx.extensionId, projectId: "proj-1", role: "context" }],
  );
  const result = await startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "workspace-7" });
  expect(f.created).toEqual([]);
  expect(result.workspace.id).toBe("workspace-7");
  f.ctx.workspaces.get = (async () => ({ ...home, project_id: "other" })) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "elsewhere" })).rejects.toThrow(
    'Unknown workspace "elsewhere"',
  );
});

test("starts a linked worktree on the device that owns it", async () => {
  const f = await setup();
  const ticket = await f.ticket("Remote worktree");
  const remote = {
    ...home,
    id: "remote",
    provider_id: "pstdio.worktree",
    execution_kind: "local" as const,
    root_path: null,
    device: { ownerId: "account", id: "other-device", name: "Other device" },
    anchors_json: [{ type: "ticket", id: ticket.id }],
  };
  f.ctx.workspaces.get = async () => remote;
  await startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: remote.id });
  expect(f.sessions[0]).toMatchObject({ workspaceId: "remote", deviceId: "other-device" });

  f.ctx.workspaces.get = async () => ({ ...remote, provider_id: "pstdio.root", is_default: true });
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: remote.id })).rejects.toThrow(
    "Start work from Other device",
  );
  expect(f.sessions).toHaveLength(1);
});

test("refuses the project folder chosen as an existing workspace while another session runs in it", async () => {
  const f = await setup();
  const ticket = await f.ticket("Shared folder");
  f.ctx.workspaces.get = (async (id: string) => (id === "home" ? home : null)) as never;
  await f.ctx.resources.addAnchors({ type: "workspace", id: "home", extensionId: "pstdio", projectId: "proj-1" }, [
    { type: "ticket", id: ticket.id, extensionId: f.ctx.extensionId, projectId: "proj-1", role: "context" },
  ]);
  f.ctx.sessions.query = (async () => ({ items: [{ id: "writer" }], nextCursor: null })) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id, workspaceId: "home" })).rejects.toThrow(
    "Another session is running in the project folder",
  );
  expect(f.sessions).toEqual([]);
});

// The first launch in the project folder waits until released; other launches go straight through.
const holdFirstLaunch = (f: Awaited<ReturnType<typeof setup>>) => {
  const { promise: release, resolve } = Promise.withResolvers<void>();
  const create = f.ctx.sessions.create;
  let held = false;
  f.ctx.sessions.create = (async (input: { workspaceId?: string }) => {
    if (input.workspaceId === "home" && !held) {
      held = true;
      await release;
    }
    return create(input as never);
  }) as never;
  return resolve;
};
const outcome = (run: unknown) =>
  Promise.resolve(run).then(
    () => "started",
    (error: Error) => error.message,
  );

test("refuses a second project-folder start while one is still starting", async () => {
  const f = await setup();
  const first = await f.ticket("First");
  const second = await f.ticket("Second");
  const release = holdFirstLaunch(f);
  const starting = startWorkCommand.run(f.ctx, { ticket: first.id });
  expect(await outcome(startWorkCommand.run(f.ctx, { ticket: second.id }))).toBe(
    "Another ticket is starting in the project folder. Retry when it has started.",
  );
  release();
  expect((await starting).workspace.id).toBe("home");
});

test("starts work in another workspace while a project-folder start is still starting", async () => {
  const f = await setup();
  const first = await f.ticket("First");
  const second = await f.ticket("Second");
  const release = holdFirstLaunch(f);
  const starting = startWorkCommand.run(f.ctx, { ticket: first.id });
  expect(
    await outcome(startWorkCommand.run(f.ctx, { ticket: second.id, workspace: { providerId: "pstdio.folder" } })),
  ).toBe("started");
  release();
  await starting;
});

test("a provider that returns the busy project folder leaves no link behind", async () => {
  const f = await setup();
  const ticket = await f.ticket("Shared folder");
  f.ctx.workspaces.create = (async (input: { anchors: never[] }) => {
    await f.ctx.resources.addAnchors(
      { type: "workspace", id: "home", extensionId: "pstdio", projectId: "proj-1" },
      input.anchors,
    );
    return home;
  }) as never;
  f.ctx.sessions.query = (async () => ({ items: [{ id: "writer" }], nextCursor: null })) as never;
  await expect(
    startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.root" } }),
  ).rejects.toThrow("Another session is running in the project folder");
  expect(await linkedTicketIds(f, "home")).toEqual([]);
});

const linkHome = (f: Awaited<ReturnType<typeof setup>>, ticketId: string) =>
  f.ctx.resources.addAnchors(homeRef, [
    { type: "ticket", id: ticketId, extensionId: f.ctx.extensionId, projectId: "proj-1", role: "context" },
  ]);

test("links the project folder only once it is ready and removes the link when the launch fails", async () => {
  const f = await setup();
  const ticket = await f.ticket("Folder");
  f.ctx.workspaces.getDefault = (async () => ({ ...home, setup_error: "Folder is missing" })) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id })).rejects.toThrow("Folder is missing");
  expect(await linkedTicketIds(f, "home")).toEqual([]);

  f.ctx.workspaces.getDefault = (async () => home) as never;
  f.ctx.sessions.create = (async () => {
    throw Object.assign(new Error("Harness unavailable"), { name: "SessionCreateRefused" });
  }) as never;
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id })).rejects.toThrow("Harness unavailable");
  expect(await linkedTicketIds(f, "home")).toEqual([]);
});

test("choosing the project folder's provider keeps an existing link when the start fails", async () => {
  const f = await setup();
  const ticket = await f.ticket("Linked folder");
  await linkHome(f, ticket.id);
  f.ctx.sessions.query = (async () => ({ items: [{ id: "writer" }], nextCursor: null })) as never;
  await expect(
    startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.root" } }),
  ).rejects.toThrow("Another session is running in the project folder");
  f.ctx.sessions.query = (async () => ({ items: [], nextCursor: null })) as never;
  f.ctx.sessions.create = (async () => {
    throw new Error("Harness unavailable");
  }) as never;
  await expect(
    startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.root" } }),
  ).rejects.toThrow("Harness unavailable");
  expect(await linkedTicketIds(f, "home")).toEqual([ticket.id]);
  expect(f.created).toEqual([]);
});

test("a provider shared with the project folder still creates a workspace with its params", async () => {
  const f = await setup();
  const ticket = await f.ticket("Fresh folder");
  f.ctx.workspaces.getDefault = (async () => ({ ...home, provider_id: "pstdio.folder" })) as never;
  const params = { path: "/elsewhere" };
  const result = await startWorkCommand.run(f.ctx, {
    ticket: ticket.id,
    workspace: { providerId: "pstdio.folder", params },
  });
  expect(f.created).toEqual([expect.objectContaining({ providerId: "pstdio.folder", params })]);
  expect(result.workspace.id).toBe("chosen");
});

test("a provider that hands back the busy project folder is refused and keeps its existing link", async () => {
  const f = await setup();
  const ticket = await f.ticket("Linked folder");
  await linkHome(f, ticket.id);
  f.ctx.workspaces.create = (async () => home) as never;
  f.ctx.sessions.query = (async () => ({ items: [{ id: "writer" }], nextCursor: null })) as never;
  await expect(
    startWorkCommand.run(f.ctx, { ticket: ticket.id, workspace: { providerId: "pstdio.folder" } }),
  ).rejects.toThrow("Another session is running in the project folder");
  expect(await linkedTicketIds(f, "home")).toEqual([ticket.id]);
});

test("keeps the ticket linked to the project folder when the launch response is uncertain", async () => {
  const f = await setup();
  const ticket = await f.ticket("Interrupted reply");
  const create = f.ctx.sessions.create;
  f.ctx.sessions.create = async (input) => {
    await create(input);
    throw new Error("Could not record the session event");
  };
  await expect(startWorkCommand.run(f.ctx, { ticket: ticket.id })).rejects.toThrow(
    "Could not record the session event",
  );
  expect(f.sessions).toHaveLength(1);
  expect(await linkedTicketIds(f, "home")).toEqual([ticket.id]);
});
