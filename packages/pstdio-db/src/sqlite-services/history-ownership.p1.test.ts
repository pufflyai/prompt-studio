import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

const alice = { managerOrigin: "https://manager.example", accountId: "alice" };
const bob = { ...alice, accountId: "bob" };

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
    const change = local.history.pending()[0]!;
    expect(local.history.capture("workspace", "w", change.revision, bob)?.row?.id).toBe("w");
    expect(local.history.capture("workspace", "w", change.revision, alice)).toBeNull();
    expect(local.history.pending()).toEqual([change]);
    local.projects.hardDelete("p");
    expect(local.history.pending()).toEqual([]);
    local.projects.create({ id: "p", name: "Recreated project" });
    local.workspaces.create({ id: "w", project_id: "p", name: "New source", workspace_shorthand: "WS-1" });
    const next = local.history.pending()[0]!;
    expect(local.history.capture("workspace", "w", next.revision, alice)?.row?.id).toBe("w");
  } finally {
    connection.close();
  }
});
