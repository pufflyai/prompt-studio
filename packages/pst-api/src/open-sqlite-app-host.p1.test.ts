import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { resolveAppConfig } from "./app-config";
import { emitActivityEvent } from "./features/activity/activity-events";
import { EventBus } from "./features/sync/event-bus";
import { openSqliteAppHost } from "./open-sqlite-app-host";
import { readSessionExit } from "./services/session-exit";

const options = (home: string) => ({
  config: resolveAppConfig({
    env: { PSTDIO_DB_PATH: join(home, "pstdio.db"), PSTDIO_STORAGE_PATH: join(home, "storage") },
  }),
  eventBus: new EventBus(),
  experimental: true,
  getCommandDeps: () => {
    throw new Error("No commands before route activation");
  },
});

test("SQLite host boots the account, queue, settings and local history with one device across restarts", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-host-"));
  try {
    const sessionId = crypto.randomUUID();
    const input = options(home);
    const first = await openSqliteAppHost(input);
    const { deviceId } = first;
    try {
      expect(await first.identity.read()).toBeNull();
      expect((await first.domain.accountService.status()).login).toBeNull();
      await first.domain.projectService.create({ id: "p", name: "Local" });
      await first.domain.settingsService.update({
        notifications_enabled: true,
        teams_enabled: true,
        managed_extensions_enabled: true,
      });
      await first.domain.sessionService.create(
        { id: sessionId, project_id: "p", title: "Stored", agent: "example.agent" },
        { emitStartedHook: false },
      );
      await first.domain.sessionQueueEntriesService.create({
        session_id: sessionId,
        request_kind: "follow_up",
        prompt: "Next",
        model: "model",
        params_json: {},
      });
      await first.publication.drain();
      expect(await first.history.getSession(sessionId, "p")).toBeNull();
      expect(await first.history.messages(sessionId, "p")).toBeNull();
      expect(await first.history.getWorkspace("other", "p")).toBeNull();
      expect(first.state.local.history.owner("session", sessionId)).toBeNull();
      expect((await first.domain.syncService.getFullState()).sessions).toContainEqual(
        expect.objectContaining({ id: sessionId }),
      );
    } finally {
      await Promise.all([first.close(), first.close()]);
    }
    expect(first.identity.signal.aborted).toBe(true);
    await expect(first.history.messages(sessionId, "p")).rejects.toThrow("closed");
    await expect(first.history.getWorkspace("other", "p")).rejects.toThrow("closed");
    const second = await openSqliteAppHost(options(home));
    try {
      expect(second.deviceId).toBe(deviceId);
      expect(await second.domain.settingsService.get()).toMatchObject({
        notifications_enabled: true,
        teams_enabled: true,
        managed_extensions_enabled: true,
      });
      expect(await second.domain.sessionService.get(sessionId)).toMatchObject({ title: "Stored" });
      expect(await second.domain.sessionQueueEntriesService.listUndispatchedBySession(sessionId)).toMatchObject([
        { prompt: "Next" },
      ]);
      expect(existsSync(join(home, "pstdio.db"))).toBe(false);
    } finally {
      await second.close();
    }
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});

test("failed settings initialization drains the SQLite account and history before the next writer", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-host-failure-"));
  try {
    const db = openSqliteDatabase({ home, experimental: true });
    try {
      db.sqlite.exec(`CREATE TRIGGER forbid_settings BEFORE INSERT ON device_preferences
WHEN NEW.key='settings_created_at' BEGIN SELECT RAISE(ABORT,'settings unavailable'); END;`);
    } finally {
      db.close();
    }
    await expect(openSqliteAppHost(options(home))).rejects.toThrow();
    const repair = openSqliteDatabase({ home, experimental: true });
    try {
      repair.sqlite.exec("DROP TRIGGER forbid_settings");
    } finally {
      repair.close();
    }
    const host = await openSqliteAppHost(options(home));
    try {
      expect(await host.domain.settingsService.get()).toMatchObject({
        teams_enabled: false,
        managed_extensions_enabled: false,
      });
    } finally {
      await host.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("host transfer admission rechecks installation after hashing, drains on removal and reopens after a failed removal", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-host-assets-"));
  try {
    const host = await openSqliteAppHost(options(home));
    try {
      await host.domain.projectService.create({ id: "p", name: "Local" });
      const assets = host.domain.assetTransferService;
      const owner = { workbenchId: "p", extensionId: "example.upload" };
      const bytes = new Blob(["do not stage"]);
      await expect(
        assets.stage(owner, "stale", bytes, undefined, async () => {
          throw new Error("installation changed");
        }),
      ).rejects.toThrow("installation changed");
      expect(await assets.get(owner, "stale")).toBeNull();
      const started = Promise.withResolvers<void>();
      const cancelled = Promise.withResolvers<void>();
      const stalled = assets
        .stage(owner, "blocked", {
          size: 7,
          type: "text/plain",
          stream: () =>
            new ReadableStream<Uint8Array<ArrayBuffer>>({
              pull: () => {
                started.resolve();
              },
              cancel: () => cancelled.resolve(),
            }),
          slice: () => bytes,
        })
        .catch((error: unknown) => error);
      await started.promise;
      await expect(
        assets.withProjectRemoval("p", async () => {
          await cancelled.promise;
          expect(await stalled).toBeInstanceOf(Error);
          await expect(assets.get(owner, "blocked")).rejects.toThrow("removing");
          throw new Error("removal interrupted");
        }),
      ).rejects.toThrow("removal interrupted");
      const reference = await assets.stage(owner, "blocked", bytes);
      expect(await new Response(await assets.read(owner, reference)).text()).toBe("do not stage");
    } finally {
      await host.close();
    }
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});

test("SQLite retains the exact terminal cause in a session log, truncates a rolled-back tail and cleans up on removal", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-session-log-"));
  const input = options(home);
  const id = "one";
  const projectId = "p";
  const logPath = join(
    home,
    "storage",
    "files",
    Buffer.from(projectId).toString("base64url"),
    "session-events",
    `${createHash("sha256").update(id).digest("hex")}.jsonl`,
  );
  const readLog = () =>
    readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  try {
    const first = await openSqliteAppHost(input);
    try {
      await first.domain.projectService.create({ id: projectId, name: "Local" });
      const sessions = first.state.app.sessionsDBService;
      await sessions.create({ id, project_id: projectId, title: "test", agent: "example" });
      await emitActivityEvent(first.domain, {
        projectId,
        resourceId: id,
        resourceType: "session",
        eventType: "session_created",
        summary: "Created",
        payload: {},
      });
      const ended = await sessions.updateStatus(id, "cancelled", { exitCause: "user_stop" });
      expect(ended?.status).toBe("cancelled");
      await emitActivityEvent(first.domain, {
        projectId,
        resourceId: id,
        resourceType: "session",
        eventType: "session_status_updated",
        summary: "Updated",
        payload: {},
      });
      expect(readLog().map((entry) => entry.eventType)).toEqual([
        "session_created",
        "session_execution_ended",
        "session_status_updated",
      ]);
    } finally {
      await first.close();
    }
    const raw = openSqliteDatabase({ home, experimental: true });
    raw.sqlite.exec(
      "CREATE TRIGGER fail_log BEFORE INSERT ON meta WHEN NEW.key LIKE 'session-log:%' BEGIN SELECT RAISE(ABORT,'log write interrupted'); END",
    );
    raw.close();
    const second = await openSqliteAppHost(input);
    try {
      const logs = second.domain.activityEventsService;
      const sessions = second.state.app.sessionsDBService;
      const row = (await sessions.get(id))!;
      expect(await readSessionExit(logs, { ...row, project_id: projectId })).toMatchObject({ cause: "user_stop" });
      expect(await readSessionExit(logs, { ...row, project_id: "elsewhere" })).toBeNull();
      await sessions.updateStatus(id, "in_progress");
      await expect(sessions.updateStatus(id, "completed")).rejects.toThrow("log write interrupted");
      expect((await sessions.get(id))?.status).toBe("in_progress");
    } finally {
      await second.close();
    }
    const repair = openSqliteDatabase({ home, experimental: true });
    repair.sqlite.exec("DROP TRIGGER fail_log");
    repair.close();
    const third = await openSqliteAppHost(input);
    try {
      const sessions = third.state.app.sessionsDBService;
      const ended = (await sessions.updateStatus(id, "disconnected"))!;
      expect(
        await readSessionExit(third.domain.activityEventsService, { ...ended, project_id: projectId }),
      ).toMatchObject({ cause: "worker_lost" });
      expect(readLog().map((entry) => entry.payload.cause ?? null)).toEqual([null, "user_stop", null, "worker_lost"]);
      expect((await sessions.remove(id, async () => {})).status).toBe("removed");
      expect(existsSync(logPath)).toBe(false);
    } finally {
      await third.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("cancelling queued work saves the stop cause and project removal drops its log checkpoint", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-stop-"));
  const input = options(home);
  try {
    const host = await openSqliteAppHost(input);
    try {
      const { app } = host.state;
      await host.domain.projectService.create({ id: "p", name: "Local" });
      const session = await app.sessionsDBService.createQueuedWithEntry({
        project_id: "p",
        agent: "example",
        title: "queued",
        prompt: "start",
        request_kind: "start",
      });
      const stopped = (await app.sessionsDBService.cancelQueued(session.id))!;
      const logs = host.domain.activityEventsService;
      expect(await readSessionExit(logs, { ...stopped, project_id: "p" })).toMatchObject({ cause: "user_stop" });
      await app.projectsDBService.hardDelete("p");
      expect(logs.lastSessionExit("p", session.id)).toBeNull();
      expect(existsSync(join(home, "storage", "files", Buffer.from("p").toString("base64url")))).toBe(false);
    } finally {
      await host.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the SQLite host retires native editor authority and reopens its recorded issuer", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-native-editor-"));
  const owner = { projectId: "p", ownerId: "example.notes" };
  const kinds = { note: { text: ["/body"] } };
  const controller = new AbortController();
  const request = {
    owner,
    id: "editor",
    path: "/body",
    admission: { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() },
  };
  try {
    const first = await openSqliteAppHost(options(home));
    const editor = await (async () => {
      try {
        await first.domain.projectService.create({ id: "p", name: "Editor" });
        await first.state.manager.records.registerKinds({ ...owner, kinds });
        await first.state.manager.records
          .forOwner(owner)
          .commit({ operationId: "seed", edits: [{ id: "editor", kind: "note", replace: { body: "initial" } }] });
        return await first.nativeFields.open(request);
      } finally {
        await first.close();
      }
    })();
    const context = editor.initial.context;
    await expect(editor.snapshot(context)).rejects.toThrow();
    const second = await openSqliteAppHost(options(home));
    try {
      await second.state.manager.records.registerKinds({ ...owner, kinds });
      const resumed = await second.nativeFields.open({ ...request, context });
      expect(resumed.initial.context.writer).toEqual(context.writer);
      resumed.release();
    } finally {
      await second.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("action summaries are bound to the verified session request and remain in its private log", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-actions-"));
  const input = options(home);
  try {
    const first = await openSqliteAppHost(input);
    try {
      const { createSessionActions } = await import("./features/extensions/command-environment/session-actions");
      await first.domain.projectService.create({ id: "p", name: "Team" });
      const sessions = first.state.app.sessionsDBService;
      for (const id of ["one", "other"])
        await sessions.create({ id, project_id: "p", title: "test", agent: "example" });
      const authority = {
        version: 1,
        projectId: "p",
        deviceId: "device",
        subject: { kind: "session-request", sessionId: "one", requestId: "req", deviceId: "device" },
      } as const;
      const options = { projectId: "p", extensionId: "pstdio.planner", events: first.domain.activityEventsService };
      const action = {
        kind: "ticket-change",
        summary: "Moved a ticket",
        requestId: "spoof",
        sessionId: "other",
        extensionId: "spoof",
      };
      for (const invalid of [
        undefined,
        { ...authority, projectId: "q" },
        { ...authority, subject: null },
        { ...authority, subject: { ...authority.subject, deviceId: "elsewhere" } },
      ]) {
        await expect(createSessionActions({ ...options, authority: invalid }).record(action)).rejects.toThrow(
          "verified",
        );
      }
      const api = createSessionActions({ ...options, authority });
      for (let i = 0; i < 51; i++) await api.record({ ...action, summary: `Moved ${i}` });
      expect(await api.recent("other")).toEqual([]);
      const page = await api.recent("one");
      expect(page).toHaveLength(50);
      expect(page[0]).toMatchObject({
        kind: "ticket-change",
        summary: "Moved 50",
        requestId: "req",
        extensionId: "pstdio.planner",
      });
      expect(page.at(-1)?.summary).toBe("Moved 1");
      expect(new Set(page.map((item) => item.id)).size).toBe(50);
      await sessions.updateStatus("one", "completed");
    } finally {
      await first.close();
    }
    const second = await openSqliteAppHost(input);
    try {
      const events = second.domain.activityEventsService;
      expect(events.recentSessionActions("q", "one")).toEqual([]);
      expect(events.recentSessionActions("p", "one")[0]?.summary).toBe("Moved 50");
      expect(events.lastSessionExit("p", "one")).toMatchObject({ cause: "completed" });
      await second.state.app.sessionsDBService.remove("one", async () => {});
      expect(events.recentSessionActions("p", "one")).toEqual([]);
    } finally {
      await second.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
