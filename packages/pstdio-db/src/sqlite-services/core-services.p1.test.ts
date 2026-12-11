import { afterEach, expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

const connections: Array<ReturnType<typeof openSqliteDatabase>> = [];
afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});
const setup = () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  connections.push(connection);
  return createSqliteCoreServices(connection.db);
};

test("atomically creates a queued session and guards dispatch and revision ownership", () => {
  const services = setup();
  const project = services.projects.create({ id: "p", name: "Project" });
  const workspace = services.workspaces.create({
    project_id: project.id,
    workspace_shorthand: "WS-1",
    name: "Workspace",
  });
  const { session, entry } = services.sessions.createQueued({
    id: "s",
    project_id: project.id,
    workspace_id: workspace.id,
    title: "Session",
    prompt: "First",
    params_json: { trusted: true },
  });
  expect(session.status).toBe("queued");
  expect(services.queue.updatePending(entry.queue_position, { prompt: "Second" }, "stale")).toBeNull();
  const edited = services.queue.updatePending(entry.queue_position, { prompt: "Second" }, entry.revision)!;
  expect(edited.prompt).toBe("Second");
  expect(services.sessions.claimQueued(session.id, entry.queue_position)?.status).toBe("in_progress");
  expect(services.sessions.claimQueued(session.id, entry.queue_position)).toBeNull();
  expect(services.queue.updatePending(entry.queue_position, { prompt: "Lost" }, edited.revision)).toBeNull();
  expect(services.sessions.updateStatus(session.id, "completed", { expectedStatus: "queued" })).toBeNull();
  expect(services.sessions.updateStatus(session.id, "completed", { expectedStatus: "in_progress" })?.status).toBe(
    "completed",
  );
});

test("credentials replace one global slot and project deletion cleans core metadata", () => {
  const services = setup();
  services.projects.create({ id: "p", name: "Project" });
  const key = { projectId: null, extensionId: "tool", contributionId: "api" };
  const first = services.credentials.upsert({
    ...key,
    provider: "https://example.test",
    authType: "oauth",
    scopes: ["read"],
    secretRef: "secret1",
  });
  const second = services.credentials.upsert({
    ...key,
    provider: "https://example.test",
    authType: "oauth",
    scopes: ["write"],
    secretRef: "secret2",
  });
  expect(second.id).toBe(first.id);
  expect(services.credentials.get(key)?.scopes).toEqual(["write"]);
  services.preferences.set(
    { scope: "project", scope_id: "p", project_id: "p", extension_id: "tool", key: "layout" },
    { width: 3 },
  );
  services.projections.put({
    project_id: "p",
    item_id: "i",
    path: "diagram.md",
    root: "/workspace",
    baseline_sha256: "a",
    pending_sha256: null,
  });
  services.schedules.claim({ projectId: "p", scheduleId: "tool:daily", occurrence: "2026-12-10T12:00:00.000Z" });
  expect(services.projects.hardDelete("p")).toBe(true);
  expect(services.preferences.get({ scope: "project", scope_id: "p", extension_id: "tool", key: "layout" })).toBeNull();
  expect(services.projections.get("p", "i")).toBeNull();
  expect(services.schedules.get("p", "tool:daily")).toBeNull();
  expect(services.credentials.get(key)?.secret_ref).toBe("secret2");
});

test("file references protect transcript bytes and schedule cursors retain the latest occurrence", () => {
  const services = setup();
  services.projects.create({ id: "p", name: "Project" });
  const file = services.files.insert({
    id: "f",
    project_id: "p",
    file_name: "transcript.jsonl",
    file_kind: "session",
    storage_path: "sessions/f",
    size_bytes: 10,
  });
  services.sessions.create({ id: "s", project_id: "p", title: "Session", session_file_id: file.id });
  expect(() => services.files.remove(file.id)).toThrow("in use");
  const schedule = { projectId: "p", scheduleId: "tool:daily" };
  expect(services.schedules.claim({ ...schedule, occurrence: "2026-12-10T12:00:00.000Z" })).toBe(true);
  expect(services.schedules.claim({ ...schedule, occurrence: "2026-12-10T12:00:00.000Z" })).toBe(false);
  expect(services.schedules.claim({ ...schedule, occurrence: "2026-12-09T12:00:00.000Z" })).toBe(false);
  expect(services.schedules.claim({ ...schedule, occurrence: "2026-12-11T12:00:00.000Z" })).toBe(true);
  expect(services.schedules.get("p", "tool:daily")?.occurrence).toBe("2026-12-11T12:00:00.000Z");
});

test("extension enablement, notification deduplication and token metadata round-trip", () => {
  const services = setup();
  services.projects.create({ id: "p", name: "Project" });
  const source = services.extensions.register({
    install_name: "tool",
    extension_id: "example.tool",
    display_name: "Tool",
    source_kind: "local_path",
    source_path: "/tools/example",
    manifest_json: { commands: ["check"] },
  });
  services.extensions.enable("p", source.id, { colour: "green" });
  expect(services.extensions.listProject("p")[0].config_json).toEqual({ colour: "green" });
  expect(services.extensions.setEnabled("p", source.id, false)?.enabled).toBe(false);
  const first = services.notifications.create({
    project_id: "p",
    source: "tool",
    origin: "command",
    title: "Ready",
    kind: "info",
    dedupe_key: "build",
    target_json: { type: "session", id: "s" },
  });
  const second = services.notifications.create({
    project_id: "p",
    source: "tool",
    origin: "command",
    title: "Updated",
    kind: "info",
    dedupe_key: "build",
    target_json: { type: "session", id: "s" },
  });
  expect(second.id).toBe(first.id);
  expect(services.notifications.list({ projectId: "p", resourceType: "session", resourceId: "s" })[0].title).toBe(
    "Updated",
  );
  expect(services.notifications.setStatus("p", first.id, "done")?.status).toBe("done");
  services.tokens.create({
    id: "t",
    name: "Deploy",
    created_by: "local",
    token_prefix: "prefix",
    token_digest: "digest",
    project_id: "p",
    command_scopes_json: ["example.tool.deploy"],
    expires_at: "2099-01-01T00:00:00.000Z",
  });
  expect(services.tokens.getByPrefix("prefix")?.command_scopes_json).toEqual(["example.tool.deploy"]);
  expect(services.tokens.revoke("t")?.revoked_at).not.toBeNull();
});
