import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { historyAccount, historyFixture } from "./history.fixture";
import { historyItemId } from "./identity";
import type { HistoryJournal } from "./publisher";
import { transcriptChunkBytes } from "./transcript";

test("private history publishes captured session, queue and workspace files durably and pages by declared queries", async () => {
  const state = await historyFixture();
  try {
    const bytes = Buffer.alloc(transcriptChunkBytes + 17, 7);
    const file = await state.file("transcript", bytes);
    const logBytes = Buffer.from("workspace started\n");
    const log = await state.file("startup", logBytes);
    state.local.workspaces.create({
      id: "w",
      project_id: "p",
      name: "Workspace",
      workspace_shorthand: "WS1",
      startup_log_file_id: log.id,
    });
    state.local.sessions.createQueued({
      id: "s",
      project_id: "p",
      workspace_id: "w",
      title: "Session",
      session_file_id: file.id,
      prompt: "Continue here",
      model: "model",
    });
    state.local.sessions.create({ id: "second", project_id: "p", title: "Another session" });
    const result = await state.publisher().drain();
    expect(result.acknowledged).toBe(3);
    expect(state.local.history.pending()).toEqual([]);
    const history = state.query();
    const first = await history.sessions({ limit: 1, count: true });
    const second = await history.sessions({ limit: 1, after: first.next!, count: true });
    expect(first.total).toBe(2);
    expect(second.total).toBe(2);
    expect(new Set([...first.rows, ...second.rows].map((row) => row.entityId))).toEqual(new Set(["s", "second"]));
    expect(second.next).toBeNull();
    expect(
      (await history.sessions({ workspaceId: "w", deviceId: "device-a", archived: false })).rows.map(
        (row) => row.entityId,
      ),
    ).toEqual(["s"]);
    expect((await history.workspaces()).rows[0].row.name).toBe("Workspace");
    expect(await history.queue("s")).toMatchObject([{ prompt: "Continue here", model: "model" }]);
    expect((await history.session("s"))?.transcript?.chunks.map((chunk) => chunk.$asset.byteLength)).toEqual([
      transcriptChunkBytes,
      17,
    ]);
    await writeFile(file.storage_path, "newer bytes are not the published snapshot");
    expect(Buffer.from(await new Response(await history.transcript("s")).arrayBuffer())).toEqual(bytes);
    expect(await new Response(await history.startupLog("w")).text()).toBe(logBytes.toString());
    await state.reopen();
    expect((await state.query().session("s"))?.row.title).toBe("Session");
    expect(Buffer.from(await new Response(await state.query().transcript("s")).arrayBuffer())).toEqual(bytes);
    state.local.sessions.remove("s");
    state.local.workspaces.remove("w");
    await state.publisher().drain();
    expect(await state.query().session("s")).toBeUndefined();
    expect(await state.query().queue("s")).toEqual([]);
    expect(await state.query().workspace("w")).toBeUndefined();
    expect(await readFile(file.storage_path, "utf8")).toBe("newer bytes are not the published snapshot");
  } finally {
    await state.close();
  }
});

test("a newer app revision cannot be acknowledged by an older captured publication", async () => {
  const state = await historyFixture();
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Captured first" });
    let updated = false;
    const journal: HistoryJournal = {
      ...state.local.history,
      capture(kind, id, revision, owner) {
        const captured = state.local.history.capture(kind, id, revision, owner);
        if (!updated && captured?.kind === "session") {
          updated = true;
          state.local.sessions.archive(id);
        }
        return captured;
      },
    };
    const result = await state.publisher({ journal }).drain();
    expect(result.committed).toBe(2);
    expect(result.acknowledged).toBe(1);
    expect((await state.query().session("s"))?.row.archived).toBe(true);
    expect((await state.query().sessions({ archived: false })).rows).toEqual([]);
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});

test("a changed source file leaves its journal pending and restart repairs the current snapshot", async () => {
  const state = await historyFixture();
  try {
    const bytes = Buffer.from("captured bytes");
    const file = await state.file("file", bytes);
    state.local.sessions.create({ id: "s", project_id: "p", title: "Pending", session_file_id: file.id });
    const revision = state.local.history.pending()[0].revision;
    await writeFile(file.storage_path, "different bytes");
    await expect(state.publisher().drain()).rejects.toThrow("snapshot changed");
    expect(state.local.history.pending()[0].revision).toBe(revision);
    expect(await state.query().session("s")).toBeUndefined();
    await state.reopen();
    expect(state.local.history.pending()[0].revision).toBe(revision);
    await writeFile(file.storage_path, bytes);
    await state.publisher().drain();
    expect(state.local.history.pending()).toEqual([]);
    expect(await new Response(await state.query().transcript("s")).text()).toBe(bytes.toString());
  } finally {
    await state.close();
  }
});

test("history items keep project, private user and source-device identities separate", async () => {
  const state = await historyFixture();
  try {
    state.local.projects.create({ id: "q", name: "Another project" });
    await state.register("q");
    await state.register("p", "user-b");
    state.local.sessions.create({ id: "s", project_id: "p", title: "Device A" });
    state.local.sessions.create({ id: "q-session", project_id: "q", title: "Project Q" });
    await state.publisher().drain();
    state.local.sessions.archive("s");
    await state.publisher({ deviceId: "device-b" }).drain();
    const history = state.query();
    expect((await history.sessions({ count: true })).total).toBe(2);
    expect((await history.session("s", "device-a"))?.row.archived).toBe(false);
    expect((await history.session("s", "device-b"))?.row.archived).toBe(true);
    expect((await history.sessions({ deviceId: "device-a" })).rows.map((row) => row.entityId)).toEqual(["s"]);
    expect(await history.session("q-session")).toBeUndefined();
    expect((await state.query({ projectId: "q" }).sessions()).rows.map((row) => row.entityId)).toEqual(["q-session"]);
    expect((await state.query({ owner: { ...historyAccount, accountId: "user-b" } }).sessions()).rows).toEqual([]);
    expect(await state.query({ owner: { ...historyAccount, accountId: "user-b" } }).session("s")).toBeUndefined();
  } finally {
    await state.close();
  }
});

test("a failed Records SQLite write cannot acknowledge the app journal and restarts without a partial history item", async () => {
  const state = await historyFixture();
  const sqlite = new Database(await state.privateDatabase());
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Must stay pending" });
    const revision = state.local.history.pending()[0].revision;
    sqlite.exec(
      "CREATE TRIGGER deny_history BEFORE INSERT ON items WHEN NEW.kind = 'core/history-session' BEGIN SELECT RAISE(ABORT, 'history disk denied'); END",
    );
    await expect(state.publisher().drain()).rejects.toThrow("history disk denied");
    expect(state.local.history.pending()[0].revision).toBe(revision);
    expect(await state.query().session("s")).toBeUndefined();
    sqlite.exec("DROP TRIGGER deny_history");
    sqlite.close();
    await state.reopen();
    expect(await state.query().session("s")).toBeUndefined();
    await state.publisher().drain();
    expect(state.local.history.pending()).toEqual([]);
    expect((await state.query().session("s"))?.row.title).toBe("Must stay pending");
  } finally {
    sqlite.close();
    await state.close();
  }
});

test("a captured history file from another project is refused before private publication", async () => {
  const state = await historyFixture();
  try {
    state.local.projects.create({ id: "q", name: "Private other project" });
    const file = await state.file("other", Buffer.from("project Q transcript"), "q");
    state.local.sessions.create({ id: "s", project_id: "p", title: "Wrong file", session_file_id: file.id });
    await expect(state.publisher().drain()).rejects.toThrow("another project");
    expect(state.local.history.pending()).toHaveLength(1);
    expect(await state.query().session("s")).toBeUndefined();
  } finally {
    await state.close();
  }
});

test("a private session queue can empty and accept later follow-ups repeatedly", async () => {
  const state = await historyFixture();
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Follow-ups" });
    const publisher = state.publisher();
    const history = state.query();
    await publisher.drain();
    expect(await history.queue("s")).toEqual([]);
    const first = state.local.queue.create({ session_id: "s", prompt: "First follow-up", request_kind: "follow_up" });
    await publisher.drain();
    expect((await history.queue("s")).map((request) => request.prompt)).toEqual(["First follow-up"]);
    state.local.queue.complete(first.queue_position);
    await publisher.drain();
    expect(await history.queue("s")).toEqual([]);
    state.local.queue.create({ session_id: "s", prompt: "Later follow-up", request_kind: "follow_up" });
    await publisher.drain();
    expect((await history.queue("s")).map((request) => request.prompt)).toEqual(["Later follow-up"]);
  } finally {
    await state.close();
  }
});

test("publishing captured app fields preserves authoritative history links and their indexed references", async () => {
  const state = await historyFixture();
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Linked session" });
    state.local.workspaces.create({ id: "w", project_id: "p", name: "Linked workspace", workspace_shorthand: "WS1" });
    const publisher = state.publisher();
    await publisher.drain();
    const records = state.records.forOwner(state.owner());
    const sessionId = historyItemId("session", "device-a", "s");
    const workspaceId = historyItemId("workspace", "device-a", "w");
    const sessionLinks = { [`context:${workspaceId}`]: { session: true, workspace: true } };
    const workspaceLinks = { [`source:${sessionId}`]: true };
    await records.commit({
      operationId: "authoritative-links",
      edits: [
        { id: sessionId, kind: "history-session", set: { "/links": sessionLinks } },
        { id: workspaceId, kind: "history-workspace", set: { "/links": workspaceLinks } },
      ],
    });
    state.local.sessions.archive("s");
    state.local.workspaces.update("w", { name: "Changed workspace" });
    await publisher.drain();
    expect((await state.query().session("s"))?.row.archived).toBe(true);
    expect((await state.query().workspace("w"))?.row.name).toBe("Changed workspace");
    expect((await records.get(sessionId))?.value.links).toEqual(sessionLinks);
    expect((await records.get(workspaceId))?.value.links).toEqual(workspaceLinks);
    expect(await records.refs(sessionId, { dir: "out" })).toEqual([
      { src: sessionId, role: "context", dst: workspaceId },
    ]);
    expect(await records.refs(workspaceId, { dir: "out" })).toEqual([
      { src: workspaceId, role: "source", dst: sessionId },
    ]);
  } finally {
    await state.close();
  }
});
