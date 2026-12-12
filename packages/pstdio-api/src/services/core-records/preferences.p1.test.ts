import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteExtensionSettingsAppService,
  createSqliteWebviewPreferencesAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "core-preferences-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  let local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "q", name: "Second project" });
  let active: { owner: { managerOrigin: string; accountId: string }; controller: AbortController } | undefined;
  let ownerLookups = 0;
  const open = () =>
    createAppRecordsServices({
      home,
      storageRoot: join(home, "storage"),
      deviceId: "device-a",
      local,
      privateOwner: async () => {
        ownerLookups++;
        return active && { owner: active.owner, signal: active.controller.signal };
      },
    });
  let services = open();
  return {
    home,
    get ownerLookups() {
      return ownerLookups;
    },
    get preferences() {
      return services.core.preferences;
    },
    get records() {
      return services.records;
    },
    get local() {
      return local;
    },
    get db() {
      return connection.db.$client;
    },
    get appDb() {
      return connection.db;
    },
    login(accountId: string, managerOrigin = "https://manager.example") {
      active?.controller.abort();
      active = { owner: { managerOrigin, accountId }, controller: new AbortController() };
    },
    logout() {
      active?.controller.abort();
      active = undefined;
    },
    async restart() {
      await services.records.close();
      connection.close();
      connection = openSqliteDatabase({ home, experimental: true });
      local = createSqliteCoreServices(connection.db);
      services = open();
    },
    async close() {
      await services.records.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};
const key = { scope: "project", scopeId: "p", extensionId: "example.a", key: "config" };

test("global personal preferences stay in device_preferences without sign-in or a records stream", async () => {
  const f = fixture();
  const global = { ...key, scope: "global", scopeId: "global" };
  try {
    expect(await f.preferences.set({ ...global, sync: "personal", value: { enabled: true } })).toMatchObject({
      sync: "device",
      projectId: null,
    });
    expect(
      f.local.preferences.get({ scope: "global", scope_id: "global", extension_id: key.extensionId, key: key.key })
        ?.value,
    ).toEqual({ enabled: true });
    await f.restart();
    f.login("alice");
    expect(await f.preferences.get(global)).toMatchObject({ sync: "device", value: { enabled: true } });
    expect((await f.preferences.query({ ...global, limit: 1 })).rows).toHaveLength(1);
    f.logout();
    await f.preferences.set({ ...global, sync: "personal", value: { enabled: false } });
    expect(await f.preferences.get(global)).toMatchObject({ sync: "device", value: { enabled: false } });
    expect(f.ownerLookups).toBe(0);
    expect(existsSync(join(f.home, "records"))).toBe(false);
    await f.preferences.remove(global);
    expect(await f.preferences.get(global)).toBeNull();
  } finally {
    await f.close();
  }
});

test("installed settings and user webview preferences work before sign-in and persist locally after reopen", async () => {
  const f = fixture();
  try {
    const installed = f.local.extensions.register({
      install_name: "a",
      extension_id: key.extensionId,
      display_name: "Example",
      source_kind: "local_path",
      source_path: join(f.home, "extension"),
    });
    const setting = {
      owner_type: "installed_extension" as const,
      owner_id: installed.id,
      extension_id: key.extensionId,
      key: "theme",
    };
    const webview = { extension_id: key.extensionId, scope_type: "user", scope_id: "global", name: "range" };
    const adapters = () => ({
      settings: createSqliteExtensionSettingsAppService(f.appDb, f.preferences),
      webview: createSqliteWebviewPreferencesAppService(f.appDb, f.preferences),
    });
    await adapters().settings.setValue({ ...setting, value_json: "dark" });
    await adapters().webview.set({ ...webview, value_json: "now-6h" });
    expect(
      f.local.preferences.get({
        scope: "global",
        scope_id: key.extensionId,
        extension_id: key.extensionId,
        key: "setting:theme",
      })?.value,
    ).toMatchObject({ value: "dark" });
    expect(
      f.local.preferences.get({
        scope: "user",
        scope_id: "global",
        extension_id: key.extensionId,
        key: "webview:range",
      })?.value,
    ).toBe("now-6h");
    await f.restart();
    expect(await adapters().settings.getValue(setting)).toMatchObject({ value_json: "dark" });
    expect(await adapters().webview.get(webview)).toBe("now-6h");
    await adapters().webview.set({ ...webview, value_json: "now-24h" });
    expect(await adapters().webview.get(webview)).toBe("now-24h");
    expect(existsSync(join(f.home, "records"))).toBe(false);
  } finally {
    await f.close();
  }
});

test("preference scope moves keep one reusable logical slot and survive app and records reopen", async () => {
  const f = fixture();
  try {
    f.login("alice");
    for (const sync of ["device", "team", "personal"] as const) {
      await f.preferences.set({ ...key, value: { enabled: sync }, sync });
      expect(await f.preferences.get(key)).toMatchObject({ sync, value: { enabled: sync } });
    }
    expect(
      f.local.preferences.get({ scope: "project", scope_id: "p", extension_id: "example.a", key: "config" }),
    ).toBeNull();
    await f.restart();
    expect(await f.preferences.get(key)).toMatchObject({ sync: "personal", value: { enabled: "personal" } });
    expect(await f.preferences.remove(key)).toMatchObject({ value: { enabled: "personal" } });
    expect(await f.preferences.get(key)).toBeNull();
    await f.preferences.set({ ...key, value: { restored: true }, sync: "personal" });
    expect(await f.preferences.get(key)).toMatchObject({ value: { restored: true } });
  } finally {
    await f.close();
  }
});

test("preference pages stay namespace-bound and merge bounded spaces in SQLite binary order", async () => {
  const f = fixture();
  try {
    f.login("alice");
    const names = ["a", "b", "é", "𐀀", ""];
    const modes = ["device", "team", "personal"] as const;
    for (const [i, name] of names.entries())
      await f.preferences.set({ ...key, key: name, value: name, sync: modes[i % modes.length]! });
    await f.preferences.set({ ...key, extensionId: "example.b", key: "other", value: true, sync: "team" });
    const seen: string[] = [];
    let after: string | undefined;
    do {
      const page = await f.preferences.query({ ...key, limit: 2, after });
      seen.push(...page.rows.map((row) => row.key));
      after = page.next ?? undefined;
    } while (after);
    expect(seen).toEqual(names.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    const page = await f.preferences.query({ ...key, limit: 1 });
    await expect(
      f.preferences.query({ ...key, extensionId: "example.b", limit: 1, after: page.next! }),
    ).rejects.toThrow("another namespace");
    expect((await f.preferences.query({ ...key, sync: "team", limit: 10 })).rows.map((row) => row.key)).toEqual([
      "b",
      "",
    ]);
  } finally {
    await f.close();
  }
});

test("owner usage spans namespaces and projects while nested admission serializes competing local writes", async () => {
  const f = fixture();
  try {
    f.login("alice");
    const values = ['local\n"é', { team: true }, ["personal", "é"]];
    await f.preferences.set({ ...key, scope: "global", scopeId: "global", value: values[0]!, sync: "device" });
    await f.preferences.set({ ...key, value: values[1]!, sync: "team" });
    await f.preferences.set({ ...key, scopeId: "q", value: values[2]!, sync: "personal" });
    await f.preferences.set({ ...key, extensionId: "example.b", value: "excluded", sync: "team" });
    expect(await f.preferences.usage({ extensionId: key.extensionId })).toEqual({
      entries: 3,
      bytes: values.reduce((n, value) => n + Buffer.byteLength(JSON.stringify(value)), 0),
    });
    let active = 0;
    let peak = 0;
    await Promise.all(
      ["x", "y"].map((name) =>
        f.preferences.withOwnerAdmission(key.extensionId, async () => {
          active++;
          peak = Math.max(peak, active);
          try {
            await f.preferences.set({ ...key, key: name, value: name, sync: "team" });
          } finally {
            active--;
          }
        }),
      ),
    );
    expect(peak).toBe(1);
    expect((await f.preferences.usage({ extensionId: key.extensionId })).entries).toBe(5);
  } finally {
    await f.close();
  }
});

test("literal preference prefixes constrain paging and actual JSON byte usage across namespaces", async () => {
  const f = fixture();
  try {
    f.login("alice");
    const prefix = "webview:[*?_";
    const values = ['line\n"é', { content: "𐀀" }, null];
    await f.preferences.set({ ...key, key: `${prefix}a`, value: values[0]!, sync: "team" });
    await f.preferences.set({ ...key, key: `${prefix}b`, value: values[1]!, sync: "personal" });
    await f.preferences.set({
      ...key,
      scope: "global",
      scopeId: "global",
      key: `${prefix}c`,
      value: null,
      sync: "device",
    });
    await f.preferences.set({ ...key, key: "webview:unrelated", value: "excluded", sync: "team" });
    const first = await f.preferences.query({ ...key, keyPrefix: prefix, limit: 1 });
    const second = await f.preferences.query({ ...key, keyPrefix: prefix, limit: 1, after: first.next! });
    expect([first.rows[0]?.key, second.rows[0]?.key]).toEqual([`${prefix}a`, `${prefix}b`]);
    expect(second.next).toBeNull();
    expect(await f.preferences.usage({ extensionId: key.extensionId, keyPrefix: prefix })).toEqual({
      entries: 3,
      bytes: values.reduce((n, value) => n + Buffer.byteLength(JSON.stringify(value)), 0),
    });
  } finally {
    await f.close();
  }
});

test("project preference pages stay bounded across owners and bind cursors to the active account", async () => {
  const f = fixture();
  try {
    f.login("alice");
    await f.preferences.set({ ...key, key: "device", value: 1, sync: "device" });
    await f.preferences.set({ ...key, extensionId: "example.b", key: "team", value: 2, sync: "team" });
    await f.preferences.set({ ...key, extensionId: "example.b", key: "private", value: 3, sync: "personal" });
    await f.preferences.set({ ...key, scopeId: "q", key: "other-project", value: 4, sync: "team" });
    const seen: string[] = [];
    let after: string | undefined;
    do {
      const page = await f.preferences.queryProject({ projectId: "p", limit: 1, after });
      expect(page.rows.length).toBeLessThanOrEqual(1);
      seen.push(...page.rows.map((row) => row.key));
      after = page.next ?? undefined;
    } while (after);
    expect(seen).toEqual(["device", "private", "team"]);
    const first = await f.preferences.queryProject({ projectId: "p", limit: 1 });
    f.login("bob");
    await expect(f.preferences.queryProject({ projectId: "p", limit: 1, after: first.next! })).rejects.toThrow(
      "another namespace",
    );
  } finally {
    await f.close();
  }
});

test("a failed old-file cleanup resumes after the new target was durably written", async () => {
  const f = fixture();
  try {
    await f.preferences.set({ ...key, value: "old", sync: "device" });
    f.db.exec(
      "CREATE TRIGGER blocked_preference BEFORE DELETE ON device_preferences BEGIN SELECT RAISE(FAIL, 'test cleanup blocked'); END",
    );
    await expect(f.preferences.set({ ...key, value: "new", sync: "team" })).rejects.toThrow("test cleanup blocked");
    expect(
      (
        await f.records.forOwner({ projectId: "p", ownerId: "core" }).query({
          kind: "preference",
          where: { extensionId: key.extensionId, present: true },
          limit: 1,
        })
      ).rows[0]?.value.value,
    ).toBe("new");
    await f.restart();
    f.db.exec("DROP TRIGGER blocked_preference");
    expect(await f.preferences.get(key)).toMatchObject({ sync: "team", value: "new" });
    expect(
      f.local.preferences.get({ scope: "project", scope_id: "p", extension_id: key.extensionId, key: key.key }),
    ).toBeNull();
    expect(f.local.meta.get("core.preference-transitions")).toEqual({});
  } finally {
    await f.close();
  }
});

test("private preferences retain origin-account isolation through logout and account switches", async () => {
  const f = fixture();
  try {
    f.login("alice");
    await f.preferences.set({ ...key, value: "Alice", sync: "personal" });
    f.logout();
    expect(await f.preferences.get(key)).toBeNull();
    await expect(f.preferences.set({ ...key, value: "anonymous", sync: "personal" })).rejects.toThrow(
      "private_owner_unavailable",
    );
    f.login("bob");
    expect(await f.preferences.get(key)).toBeNull();
    await f.preferences.set({ ...key, value: "Bob", sync: "personal" });
    f.login("alice", "https://other.example");
    expect(await f.preferences.get(key)).toBeNull();
    f.login("alice");
    expect(await f.preferences.get(key)).toMatchObject({ value: "Alice" });
  } finally {
    await f.close();
  }
});
