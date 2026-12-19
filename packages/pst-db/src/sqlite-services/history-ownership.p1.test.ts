import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

const alice = { managerOrigin: "https://manager.example", accountId: "alice" };
const bob = { ...alice, accountId: "bob" };

test("pre-insert source claims keep never-published session and workspace changes with their admitted account after reopen", () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-history-admission-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  try {
    let local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    expect(local.history.claim("session", "s", "p", alice)).toBe(true);
    expect(local.history.claim("workspace", "w", "p", alice)).toBe(true);
    expect(local.history.owner("session", "s")).toEqual({ projectId: "p", owner: alice });
    expect(local.history.owner("workspace", "w")).toEqual({ projectId: "p", owner: alice });
    expect(local.history.pending()).toEqual([]);
    connection.close();
    connection = openSqliteDatabase({ home, experimental: true });
    local = createSqliteCoreServices(connection.db);
    expect(local.history.owner("session", "s")).toEqual({ projectId: "p", owner: alice });
    expect(local.history.claim("session", "s", "p", bob)).toBe(false);
    expect(local.history.claim("workspace", "w", "p", bob)).toBe(false);
    local.sessions.create({ id: "s", project_id: "p", title: "Admitted source" });
    local.workspaces.create({ id: "w", project_id: "p", name: "Admitted workspace", workspace_shorthand: "WS-1" });
    for (const change of local.history.pending()) {
      expect(local.history.capture(change.kind, change.id, change.revision, bob)).toBeNull();
      expect(local.history.ack(change.kind, change.id, change.revision, bob)).toBe(false);
      expect(local.history.capture(change.kind, change.id, change.revision, alice)?.row?.id).toBe(change.id);
    }
  } finally {
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("source admission keeps its exact project scope and failed-insert claims retire with project teardown", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "First project" });
    local.projects.create({ id: "other", name: "Other project" });
    expect(local.history.claim("session", "failed-insert", "p", alice)).toBe(true);
    expect(local.history.claim("session", "failed-insert", "other", alice)).toBe(false);
    expect(local.history.claim("session", "failed-insert", "p", bob)).toBe(false);
    expect(() => local.history.claim("workspace", "missing", "missing-project", alice)).toThrow("project");
    local.sessions.create({ id: "existing", project_id: "other", title: "Scoped source" });
    expect(() => local.history.claim("session", "existing", "p", alice)).toThrow("project");
    local.projects.hardDelete("p");
    expect(local.history.claim("session", "failed-insert", "other", bob)).toBe(true);
  } finally {
    connection.close();
  }
});

test("a private source claim survives failed publication, mutation, acknowledgement, deletion and restart", () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-history-owner-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  try {
    let local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    local.sessions.create({ id: "s", project_id: "p", title: "Unpublished Alice" });
    const first = local.history.pending()[0]!;
    expect(local.history.capture("session", "s", first.revision, alice)?.row?.id).toBe("s");
    // Nothing was acknowledged: the source claim must already be durable before Records work begins.
    connection.close();
    connection = openSqliteDatabase({ home, experimental: true });
    local = createSqliteCoreServices(connection.db);
    expect(local.history.capture("session", "s", first.revision, bob)).toBeNull();
    expect(local.history.ack("session", "s", first.revision, bob)).toBe(false);
    expect(
      local.history.capture("session", "s", first.revision, { ...alice, managerOrigin: "https://other.example" }),
    ).toBeNull();
    local.sessions.updateStatus("s", "failed");
    const latest = local.history.pending()[0]!;
    expect(local.history.capture("session", "s", latest.revision, bob)).toBeNull();
    const captured = local.history.capture("session", "s", latest.revision, alice);
    if (captured?.kind !== "session") throw new Error("Wrong source kind");
    expect(captured.row?.status).toBe("failed");
    expect(local.history.ack("session", "s", first.revision, alice)).toBe(false);
    expect(local.history.ack("session", "s", latest.revision, alice)).toBe(true);
    local.sessions.remove("s");
    const deleted = local.history.pending()[0]!;
    expect(deleted).toMatchObject({ deleted: true, projectId: "p" });
    expect(local.history.capture("session", "s", deleted.revision, bob)).toBeNull();
    expect(local.history.ack("session", "s", deleted.revision, bob)).toBe(false);
    expect(local.history.capture("session", "s", deleted.revision, alice)?.row).toBeNull();
    expect(local.history.ack("session", "s", deleted.revision, alice)).toBe(true);
  } finally {
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("unclaimed local sources are assigned once at authenticated capture and project deletion owns claim removal", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    local.workspaces.create({ id: "w", project_id: "p", name: "Offline", workspace_shorthand: "WS-1" });
    expect(local.history.owner("workspace", "w")).toBeNull();
    const change = local.history.pending()[0]!;
    expect(local.history.capture("workspace", "w", change.revision, bob)?.row?.id).toBe("w");
    expect(local.history.owner("workspace", "w")).toEqual({ projectId: "p", owner: bob });
    expect(local.history.capture("workspace", "w", change.revision, alice)).toBeNull();
    expect(local.history.pending()).toEqual([change]);
    local.projects.hardDelete("p");
    expect(local.history.pending()).toEqual([]);
    expect(local.history.owner("workspace", "w")).toBeNull();
    local.projects.create({ id: "p", name: "Recreated project" });
    local.workspaces.create({ id: "w", project_id: "p", name: "New source", workspace_shorthand: "WS-1" });
    const next = local.history.pending()[0]!;
    expect(local.history.capture("workspace", "w", next.revision, alice)?.row?.id).toBe("w");
  } finally {
    connection.close();
  }
});
