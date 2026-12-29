import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { sessions } from "../../db/sqlite/tables";
import { createProjectsDBService } from "../projects/projects";
import { createResourceLinksDBService } from "../resource-links";
import { createWorkspaceSessionsDBService } from "../workspace-sessions/workspace-sessions";
import { createWorkspacesDBService } from "../workspaces/workspaces";
import { createSessionsDBService } from "./sessions";

let conn: Awaited<ReturnType<typeof createDb>>;
let service: ReturnType<typeof createSessionsDBService>;
let projectId: string;
beforeEach(async () => {
  conn = createDb({ path: ":memory:" });
  service = createSessionsDBService(conn.db);
  projectId = (await createProjectsDBService(conn.db).create({ name: "query" })).id;
});
afterEach(async () => {
  try {
    await conn.close();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    conn = undefined!;
    service = undefined!;
  }
});

const create = async (title: string, agent = "claude-code", date = "2026-10-01T00:00:00.000Z") => {
  const row = await service.create({ project_id: projectId, title, agent });
  await conn.db.update(sessions).set({ created_at: date, updated_at: date }).where(eq(sessions.id, row.id));
  return row;
};

test("ticket session pages include linked workspace history without duplicate sessions", async () => {
  const workspaces = createWorkspacesDBService(conn.db);
  const links = createResourceLinksDBService(conn.db);
  const anchor = { projectId, extensionId: "example", type: "foobar", id: "selected" };
  const a = await workspaces.create({ project_id: projectId, shorthand_base: "A", anchors: [anchor] });
  const b = await workspaces.create({ project_id: projectId, shorthand_base: "B" });
  await links.add(anchor, [{ projectId, extensionId: "pstdio", type: "workspace", id: b.id }]);
  const direct = await create("Direct");
  await service.addAnchors(direct.id, [anchor]);
  const workspace = await create("Workspace");
  const second = await create("Other workspace");
  const reverse = await create("Linked from ticket");
  await links.add(anchor, [{ projectId, extensionId: "pstdio", type: "session", id: reverse.id }]);
  await create("Unrelated");
  const memberships = createWorkspaceSessionsDBService(conn.db);
  await memberships.link(a.id, direct.id);
  await memberships.link(a.id, workspace.id);
  await memberships.link(b.id, workspace.id);
  await memberships.link(b.id, second.id);
  const input = { anchor, includeWorkspaceAnchors: true, limit: 2 };
  const first = await service.query(projectId, input);
  const next = await service.query(projectId, { ...input, cursor: first.nextCursor! });
  expect([...first.rows, ...next.rows].map(({ id }) => id).sort()).toEqual(
    [direct.id, workspace.id, second.id, reverse.id].sort(),
  );
  expect((await service.query(projectId, { anchor })).rows.map(({ id }) => id)).toEqual([direct.id]);
});

test("title search filters before pagination and treats wildcard text literally", async () => {
  await create("Unrelated", "codex", "2026-10-03T00:00:00.000Z");
  const newer = await create("Fix 100%_ WORK", "codex", "2026-10-02T00:00:00.000Z");
  const older = await create("Review 100%_ work");
  await create("Review 100xy work");
  const first = await service.query(projectId, { search: "100%_ work", limit: 1 });
  expect(first.rows.map((row) => row.id)).toEqual([newer.id]);
  const next = await service.query(projectId, { search: "100%_ work", limit: 1, cursor: first.nextCursor! });
  expect(next.rows.map((row) => row.id)).toEqual([older.id]);
  expect(next.nextCursor).toBeNull();
});

test("pages newest first without duplicates when timestamps tie and sessions arrive or are archived", async () => {
  const rows = await Promise.all([create("a"), create("b"), create("c")]);
  const expected = rows
    .map((row) => row.id)
    .sort()
    .reverse();
  const first = await service.query(projectId, { limit: 2 });
  expect(first.rows.map((row) => row.id)).toEqual(expected.slice(0, 2));
  await create("new", "codex", "2026-10-02T00:00:00.000Z");
  const second = await service.query(projectId, { limit: 2, cursor: first.nextCursor! });
  expect(second.rows.map((row) => row.id)).toEqual(expected.slice(2));
  expect(second.nextCursor).toBeNull();
  await service.archive(expected[2]);
  expect((await service.query(projectId, { cursor: first.nextCursor! })).rows).toEqual([]);
  expect(
    (await service.query(projectId, { cursor: first.nextCursor!, includeArchived: true })).rows.map((row) => row.id),
  ).toEqual(expected.slice(2));
  expect((await service.query(projectId, { cursor: "invalid", limit: 0 })).rows).toHaveLength(1);
  const other = (await createProjectsDBService(conn.db).create({ name: "other" })).id;
  const foreign = await service.create({ project_id: other, title: "foreign", agent: "codex" });
  expect((await service.query(other, { cursor: first.nextCursor! })).rows.map((row) => row.id)).toEqual([foreign.id]);
  expect((await service.query(projectId)).rows.map((row) => row.id)).not.toContain(foreign.id);
});

test("combines status, harness, anchor and inclusive time filters within one project", async () => {
  const wanted = await create("wanted");
  await service.addAnchors(wanted.id, [{ type: "ticket", id: "T" }]);
  await create("other harness", "codex");
  await create("old", "claude-code", "2026-09-30T00:00:00.000Z");
  const archived = await create("archived");
  await service.archive(archived.id);
  const other = (await createProjectsDBService(conn.db).create({ name: "other" })).id;
  await service.create({ project_id: other, title: "foreign", agent: "claude-code" });
  const page = await service.query(projectId, {
    status: ["in_progress", "awaiting_input"],
    agent: "claude-code",
    anchor: { type: "ticket", id: "T" },
    createdFrom: "2026-10-01T00:00:00.000Z",
    createdTo: "2026-10-01T00:00:00.000Z",
    updatedFrom: "2026-10-01T00:00:00.000Z",
  });
  expect(page.rows.map((row) => row.id)).toEqual([wanted.id]);
  expect(page.rows[0].usage_json).toBeNull();
  expect((await service.query(projectId)).rows).toHaveLength(3);
  expect((await service.query(projectId, { includeArchived: true })).rows).toHaveLength(4);
  expect((await service.query(projectId, { status: [] })).rows).toEqual([]);
  await expect(service.query(projectId, { status: ["invalid" as never] })).rejects.toThrow("Invalid session status");
});

test("workspace membership filters do not duplicate sessions and report the selected workspace", async () => {
  const workspaces = createWorkspacesDBService(conn.db);
  const a = await workspaces.create({ project_id: projectId, shorthand_base: "A" });
  const b = await workspaces.create({ project_id: projectId, shorthand_base: "B" });
  const row = await create("linked");
  const memberships = createWorkspaceSessionsDBService(conn.db);
  await memberships.link(a.id, row.id);
  expect((await service.query(projectId)).rows).toMatchObject([{ id: row.id, workspace_id: a.id }]);
  await memberships.link(b.id, row.id);
  expect((await service.query(projectId, { workspaceId: a.id })).rows).toEqual([]);
  expect((await service.query(projectId, { workspaceId: b.id })).rows).toMatchObject([
    { id: row.id, workspace_id: b.id },
  ]);
  expect(
    (await service.query(projectId, { anchor: { projectId, extensionId: "pstdio", type: "workspace", id: a.id } }))
      .rows,
  ).toMatchObject([{ id: row.id, workspace_id: b.id }]);
});

test("default and maximum pages stay bounded while HTTP can read the complete result", async () => {
  await conn.db.insert(sessions).values(
    Array.from({ length: 205 }, (_, index) => ({
      id: `session-${String(index).padStart(3, "0")}`,
      project_id: projectId,
      title: "page",
      agent: "codex",
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-10-01T00:00:00.000Z",
    })),
  );
  expect((await service.query(projectId)).rows).toHaveLength(50);
  const page = await service.query(projectId, { limit: 1000 });
  expect(page.rows).toHaveLength(200);
  expect((await service.query(projectId, { cursor: page.nextCursor! })).rows).toHaveLength(5);
  expect((await service.query(projectId, {}, { unpaged: true })).rows).toHaveLength(205);
});

test("time bounds match equivalent ISO instants with offsets and different precision", async () => {
  const row = await create("instant");
  expect(
    (
      await service.query(projectId, {
        createdFrom: "2026-10-01T02:00:00+02:00",
        createdTo: "2026-09-30T20:00:00-04:00",
        updatedFrom: "2026-10-01T00:00:00Z",
      })
    ).rows.map((session) => session.id),
  ).toEqual([row.id]);
});

test("malformed cursor fields restart from the first page", async () => {
  const row = await create("cursor");
  const cursor = Buffer.from(JSON.stringify({ projectId, createdAt: "", id: "" })).toString("base64url");
  expect((await service.query(projectId, { cursor })).rows.map((session) => session.id)).toEqual([row.id]);
});

test("pages by latest activity and scopes anchor identity to its owner", async () => {
  const older = await create("active", "codex", "2026-10-01T00:00:00.000Z");
  const newer = await create("new", "codex", "2026-10-02T00:00:00.000Z");
  const foreign = await create("other owner", "codex", "2026-10-03T00:00:00.000Z");
  const anchor = { type: "drawing", id: "same", extensionId: "example", projectId };
  await service.addAnchors(older.id, [anchor]);
  await service.addAnchors(newer.id, [anchor]);
  await service.addAnchors(foreign.id, [{ ...anchor, extensionId: "other" }]);
  await conn.db
    .update(sessions)
    .set({ updated_at: "2026-10-04T00:00:00.000Z", last_request_started: null, last_request_ended: null });
  await conn.db
    .update(sessions)
    .set({ last_request_started: "2026-10-05T00:00:00.000Z" })
    .where(eq(sessions.id, older.id));
  const first = await service.query(projectId, { anchor, orderBy: "lastActivity", limit: 1 });
  expect(first.rows.map((row) => row.id)).toEqual([older.id]);
  const second = await service.query(projectId, {
    anchor,
    orderBy: "lastActivity",
    limit: 1,
    cursor: first.nextCursor!,
  });
  expect(second.rows.map((row) => row.id)).toEqual([newer.id]);
  expect(second.nextCursor).toBeNull();
  expect((await service.query(projectId, { anchor })).rows.map((row) => row.id)).toEqual([newer.id, older.id]);
});

test("pages by update time independently of creation and run timestamps", async () => {
  const older = await create("updated recently", "codex", "2026-10-01T00:00:00.000Z");
  const newer = await create("created recently", "codex", "2026-10-02T00:00:00.000Z");
  await conn.db.update(sessions).set({ updated_at: "2026-10-03T00:00:00.000Z" }).where(eq(sessions.id, older.id));
  await conn.db
    .update(sessions)
    .set({ last_request_started: "2026-10-04T00:00:00.000Z" })
    .where(eq(sessions.id, newer.id));
  const first = await service.query(projectId, { orderBy: "updated", limit: 1 });
  expect(first.rows.map((row) => row.id)).toEqual([older.id]);
  const second = await service.query(projectId, { orderBy: "updated", limit: 1, cursor: first.nextCursor! });
  expect(second.rows.map((row) => row.id)).toEqual([newer.id]);
  expect(second.nextCursor).toBeNull();
});

test("session queries and workspace readers exclude cross-project workspace references", async () => {
  const foreign = await createProjectsDBService(conn.db).create({ name: "Foreign workspace owner" });
  const workspace = await createWorkspacesDBService(conn.db).create({ project_id: foreign.id, shorthand_base: "F" });
  const session = await create("Owned session");
  const memberships = createWorkspaceSessionsDBService(conn.db);
  await expect(memberships.link(workspace.id, session.id)).rejects.toThrow("session project");
  // Reader isolation also applies to malformed data introduced outside the service.
  await conn.db.update(sessions).set({ workspace_id: workspace.id }).where(eq(sessions.id, session.id));
  expect((await service.query(projectId)).rows).toMatchObject([{ id: session.id, workspace_id: null }]);
  expect((await service.query(projectId, { workspaceId: workspace.id })).rows).toEqual([]);
  expect(await memberships.getWorkspaceBySessionId(session.id)).toBeNull();
  expect(await memberships.listByWorkspace(workspace.id)).toEqual([]);
});
