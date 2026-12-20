import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { resolveAppConfig } from "./app-config";
import { EventBus } from "./features/sync/event-bus";
import { openSqliteAppHost } from "./open-sqlite-app-host";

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
