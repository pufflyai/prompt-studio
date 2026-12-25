import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { EventBus } from "./features/sync/event-bus";
import { createNotificationService } from "./services/notification-service";
import { createPersonalIdentity } from "./services/personal-history/identity";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";
import { expectRejection } from "./test-utils/expect-rejection";

const fixture = (convertedAt?: number) => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-app-records-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  if (convertedAt !== undefined) {
    const { meta, projects } = createSqliteCoreServices(connection.db);
    projects.create({ id: "p", name: "Project" });
    meta.set("converted", true);
    meta.set("upgrade.convertedAt", convertedAt);
  }
  const eventBus = new EventBus();
  let shared: ReturnType<typeof createPersonalIdentity> | undefined;
  let accountId: string | null = "alice";
  let changed = () => {};
  let watches = 0;
  const state = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot: join(home, "storage"),
    deviceId: "device",
    eventBus,
    identity: () => shared,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  const identity = createPersonalIdentity({
    account: {
      watch(listener) {
        watches++;
        changed = listener;
        return () => {
          watches--;
        };
      },
      status: async () => ({
        login: accountId
          ? {
              accountId,
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
              deviceId: "device",
            }
          : null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
        features: null,
      }),
    },
    eventBus,
    changed: () => {},
  });
  if (convertedAt === undefined) state.local.projects.create({ id: "p", name: "Project" });
  return {
    state,
    home,
    eventBus,
    identity,
    get watches() {
      return watches;
    },
    attachIdentity() {
      shared = identity;
    },
    signIn(next: string | null) {
      accountId = next;
      changed();
    },
    async close() {
      try {
        await state.close();
      } finally {
        await identity.close();
        connection.close();
        rmSync(home, { recursive: true, force: true });
      }
    },
  };
};

test("the SQLite app state routes actual settings through the same attached private identity", async () => {
  const f = fixture();
  const { state } = f;
  try {
    expect(await state.privateOwner()).toBeUndefined();
    f.attachIdentity();
    const lease = (await state.privateOwner())!;
    expect(lease.signal).toBe(f.identity.signal);
    const installed = await state.app.installedExtensionSourcesDBService.register({
      install_name: "settings",
      extension_id: "example.settings",
      display_name: "Settings",
      source_kind: "local_path",
      source_path: "./settings",
    });
    const instance = await state.app.extensionInstancesDBService.create({
      installed_extension_id: installed.id,
      scope_type: "project",
      scope_id: "p",
    });
    const key = {
      owner_type: "extension_instance" as const,
      owner_id: instance.id,
      extension_id: "example.settings",
      key: "workflow",
    };
    const selected = state.app.extensionSettingsDBService.resolvePreferenceKey(key)!;
    expect(await state.extensionBindings.extensionUserDataService.hasUserData(instance.id)).toBe(false);
    await state.manager.core.preferences.set({
      ...selected,
      sync: "personal",
      value: { value: { completed: ["done"] }, created_at: "2026-12-01T00:00:00.000Z" },
    });
    expect((await state.app.extensionSettingsDBService.getValue(key))?.value_json).toEqual({ completed: ["done"] });
    expect(await state.extensionBindings.extensionUserDataService.hasUserData(instance.id)).toBe(true);
    f.signIn(null);
    expect(lease.signal.aborted).toBe(true);
    expect(await state.privateOwner()).toBeUndefined();
    expect(await state.app.extensionSettingsDBService.getValue(key)).toBeNull();
    f.signIn("alice");
    expect((await state.app.extensionSettingsDBService.getValue(key))?.value_json).toEqual({ completed: ["done"] });
    expect(f.watches).toBe(1);
  } finally {
    await f.close();
  }
});

test("closing the SQLite app state drains admitted source edits before releasing Records", async () => {
  const f = fixture();
  f.attachIdentity();
  const { state } = f;
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let writing: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;
  try {
    await state.app.sessionsDBService.create({ id: "s", project_id: "p", title: "First", agent: "test" });
    writing = state.app.filesDBService.withRemoval("file-owner", async () => {
      entered.resolve();
      await released.promise;
      await state.app.sessionsDBService.update("s", { title: "Completed admitted edit" });
    });
    await entered.promise;
    closing = state.close();
    expect(state.close()).toBe(closing);
    let closed = false;
    void closing.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    released.resolve();
    await writing;
    await closing;
    expect(state.local.sessions.get("s")?.title).toBe("Completed admitted edit");
    await expectRejection(
      Promise.resolve().then(() => state.manager.records.forOwner({ projectId: "p", ownerId: "core" }).get("missing")),
    ).toThrow("closed");
    expect((await f.identity.read())?.accountId).toBe("alice");
    expect(f.watches).toBe(1);
  } finally {
    released.resolve();
    await writing?.catch(() => {});
    await closing?.catch(() => {});
    await f.close();
  }
});

test("SQLite app state close memoizes before cleanup reentry and preserves both physical cleanup failures", async () => {
  const f = fixture();
  const { state } = f;
  const sourceClose = state.app.close;
  const recordsClose = state.manager.records.close;
  const sourceError = new Error("Source cleanup failed after drain");
  const recordsError = new Error("Records cleanup failed after drain");
  let reentered: Promise<void> | undefined;
  let recordsClosed = false;
  state.app.close = async () => {
    reentered = state.close();
    await sourceClose();
    throw sourceError;
  };
  state.manager.records.close = async () => {
    await recordsClose();
    recordsClosed = true;
    throw recordsError;
  };
  let failure: unknown;
  try {
    const pending = state.close();
    failure = await pending.catch((error: unknown) => error);
    expect(reentered).toBe(pending);
    expect(recordsClosed).toBe(true);
    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([sourceError, recordsError]);
    await expectRejection(state.close()).toBe(failure);
    expect(state.local.projects.get("p")?.name).toBe("Project");
  } finally {
    state.app.close = sourceClose;
    state.manager.records.close = recordsClose;
    // The failed app owner remains the same observed outcome; real source/Records close already ran.
    await f.close().catch((error: unknown) => {
      if (error !== failure) throw error;
    });
  }
});

test("guarded session admission uses the extension's live Records observation and rolls back stale work", async () => {
  const f = fixture();
  const { app, manager, local } = f.state;
  try {
    const owner = { projectId: "p", ownerId: "example.bot" };
    await manager.records.registerKinds({ ...owner, kinds: { binding: {} } });
    const records = manager.records.forOwner(owner);
    const write = async (label: string) =>
      records.commit({ operationId: label, edits: [{ id: "b", kind: "binding", replace: { label } }] });
    await write("first");
    const original = (await records.get("b"))!;
    const identity = {
      project_id: "p",
      owner_id: "alice",
      extension_id: owner.ownerId,
      key: "k",
      device_id: "device",
      fingerprint: "digest",
    };
    const submit = (revision: string, extension_id = owner.ownerId) =>
      app.sessionsDBService.createQueuedWithEntry({
        project_id: "p",
        agent: "test",
        title: "Guard",
        prompt: "Hello",
        request_kind: "start",
        submission: { ...identity, extension_id, preconditions: [{ recordId: "b", revision }] },
      });
    await write("second");
    const current = (await records.get("b"))!;
    const before = local.history.revision();
    await expectRejection(submit(original.at)).toThrow("saved state changed");
    await expectRejection(submit(current.at, "example.other")).toThrow("saved state changed");
    expect(local.history.revision()).toBe(before);
    expect(await app.sessionQueueEntriesDBService.listPending()).toEqual([]);
    const guard = { id: "b", at: current.at };
    const newRun = {
      operationId: "start-run",
      localGuards: [guard, { id: "run", at: null }],
      edits: [{ id: "run", kind: "binding", replace: { status: "started" } }],
    };
    expect((await records.commit(newRun)).state).toBe("saved-locally");
    expect((await records.commit(newRun)).state).toBe("saved-locally");
    expect((await records.commit({ ...newRun, operationId: "duplicate-run" })).state).toBe("refused");
    const created = await submit(current.at);
    const queue = app.sessionQueueEntriesDBService;
    expect(await queue.getSubmission(identity)).toMatchObject({ session_id: created.id, status: "queued" });
    await records.commit({ operationId: "remove", edits: [{ id: "b", kind: "binding", delete: true }] });
    const after = (await records.query({ kind: "binding", limit: 1 })).at;
    await expectRejection(
      app.sessionsDBService.queueExistingWithEntry({
        id: created.id,
        prompt: "More",
        request_kind: "follow_up",
        selection: { last_selected_model: "wrong" },
        submission: { ...identity, key: "more", precondition: { recordId: "b", revision: after } },
      }),
    ).toThrow("saved state changed");
    expect((await app.sessionsDBService.get(created.id))?.last_selected_model).toBeNull();
    expect(await queue.listPending()).toHaveLength(1);
    await app.sessionsDBService.cancelQueued(created.id);
    expect((await app.sessionsDBService.remove(created.id, async () => {})).status).toBe("removed");
    const deleted = await queue.getSubmission(identity);
    expect(deleted?.deleted_at).toBeTruthy();
    expect(deleted?.assistant_message_ids).toEqual([]);
  } finally {
    await f.close();
  }
});

test("only the last local provider may remove linked items and project preferences", async () => {
  const f = fixture();
  const { state } = f;
  try {
    f.attachIdentity();
    const owner = { projectId: "p", ownerId: "example.local" };
    const register = async (name: string) => {
      const source = await state.app.installedExtensionSourcesDBService.register({
        install_name: name,
        extension_id: owner.ownerId,
        display_name: name,
        source_kind: "local_path",
        source_path: `./${name}`,
      });
      return state.app.extensionInstancesDBService.create({
        installed_extension_id: source.id,
        scope_type: "project",
        scope_id: "p",
        enabled: false,
      });
    };
    const first = await register("first");
    const second = await register("second");
    const userData = state.extensionBindings.extensionUserDataService;
    const remove = () => state.manager.recovery.exclusive("p", () => userData.deleteForInstance(first.id));
    await state.manager.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    const notes = state.manager.records.forOwner(owner);
    await notes.commit({
      operationId: "init",
      edits: [
        { id: "first", kind: "note", replace: { links: { "next:second": true } } },
        { id: "second", kind: "note", replace: { title: "keep" } },
      ],
    });
    const preference = {
      scope: "project",
      scopeId: "p",
      extensionId: owner.ownerId,
      projectId: "p",
      key: "setting:one",
    };
    await state.manager.core.preferences.set({ ...preference, sync: "team", value: "test" });
    const disabled = { ...preference, key: "automation-disabled", sync: "device" as const, value: "2026-01-01" };
    await state.manager.core.preferences.set(disabled);
    expect((await remove()).clearedOwner).toBeNull();
    expect((await notes.get("second"))?.value.title).toBe("keep");
    await state.app.extensionInstancesDBService.remove(second.id);
    const core = state.manager.records.forOwner({ projectId: "p", ownerId: "core" });
    await core.commit({
      operationId: "link",
      edits: [
        {
          id: "activity:example",
          kind: "activity",
          replace: {
            links: {
              "subject:example.local:second": {
                coreItemTarget: { ownerId: "example.local", kind: "note", id: "second" },
              },
            },
          },
        },
      ],
    });
    await expect(remove()).rejects.toThrow("Other records");
    expect((await notes.get("second"))?.value.title).toBe("keep");
    expect((await state.manager.core.preferences.get(preference))?.value).toBe("test");
    await core.commit({ operationId: "unlink", edits: [{ id: "activity:example", kind: "activity", delete: true }] });
    expect((await remove()).clearedOwner?.extensionId).toBe(owner.ownerId);
    expect(await userData.hasUserData(first.id)).toBe(false);
    expect(await notes.get("second")).toBeUndefined();
    expect(await state.manager.core.preferences.get(preference)).toBeNull();
    const tokens = state.app.automationDBService;
    expect((await tokens.getExtensionPrincipal(preference)).disabled_at).toBe(disabled.value);
    expect((await tokens.getExtensionPrincipal({ ...preference, projectId: "unrelated" })).disabled_at).toBeNull();
  } finally {
    await f.close();
  }
});

for (const mode of ["fresh", "active", "expired"])
  test(`the rollback journal records one admitted save in the conversion window, home=${mode}`, async () => {
    const now = Date.now();
    const f = fixture(mode === "fresh" ? undefined : now - (mode === "expired" ? 31 : 1) * 86400000);
    try {
      const owner = { projectId: "p", ownerId: "example.bot" };
      const { manager, local } = f.state;
      await manager.records.registerKinds({ ...owner, kinds: { note: {} } });
      const records = manager.records.forOwner(owner);
      const commit = { operationId: "one", edits: [{ id: "b", kind: "note", replace: { title: "after upgrade" } }] };
      await records.commit(commit);
      await records.commit(commit);
      const path = join(f.home, "upgrade/since-upgrade.jsonl");
      const notices = local.notifications.list({ projectId: "p" });
      expect(notices.length).toBe(mode === "active" ? 1 : 0);
      if (mode === "active") {
        const saved = readFileSync(path, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(saved).toHaveLength(1);
        expect(saved[0].space).toBe("p/project.db");
        expect(saved[0].save.changes[0].id).toBe("example.bot:b");
        const service = createNotificationService({
          eventBus: f.eventBus,
          notificationsDb: f.state.app.notificationsDBService,
        });
        const notice = notices[0]!;
        await service.setStatus("p", notice.id, { status: "read" });
        expect(existsSync(path)).toBe(true);
        await service.setStatus("p", notice.id, { status: "dismissed" });
        expect(existsSync(path)).toBe(false);
        await records.commit({ operationId: "two", edits: [{ id: "b", kind: "note", delete: true }] });
      }
      expect(existsSync(path)).toBe(false);
    } finally {
      await f.close();
    }
  });
