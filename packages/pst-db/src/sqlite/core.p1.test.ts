import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCore } from "./core";

async function attach(core: ReturnType<typeof openCore>) {
  const source = await core.installedExtensionSourcesDBService.register({
    extension_id: "sample.test",
    source_kind: "local_path",
    source_path: "/sample",
    display_name: "Sample",
    install_name: "sample.test",
  });
  return core.extensionInstancesDBService.create({
    installed_extension_id: source.id,
    scope_type: "project",
    scope_id: "p",
  });
}
const roots: string[] = [];
function home() {
  const dir = mkdtempSync(join(tmpdir(), "ps-core-"));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("opening and creating are distinct and never adopt a foreign or linked file", () => {
  const root = home(),
    path = join(root, "core.sqlite");
  expect(() => openCore(root, "existing")).toThrow();
  expect(existsSync(path)).toBeFalse();
  {
    using db = new Database(path, { create: true });
    db.exec("create table projects(id text)");
  }
  const prior = readFileSync(path);
  expect(() => openCore(root, "create")).toThrow();
  expect(() => openCore(root, "existing")).toThrow();
  expect(readFileSync(path).equals(prior)).toBeTrue();
  const other = home();
  {
    using core = openCore(other, "create");
    expect(core.db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  }
  linkSync(join(other, "core.sqlite"), join(home(), "linked"));
  expect(() => openCore(other, "existing")).toThrow();
  const stale = home();
  writeFileSync(join(stale, "core.sqlite-wal"), "stale");
  expect(() => openCore(stale, "create")).toThrow();
});

test("environment identity, owner-scoped values and partial settings survive two connections and restart", async () => {
  const root = home();
  const key = { scope: "global", scope_id: "global", extension_id: "ext", key: "teams_enabled" } as const;
  let identity: { environmentId: string }, created: string;
  {
    using first = openCore(root, "create");
    using other = openCore(root, "existing");
    identity = await first.environmentDBService.get();
    expect(await other.environmentDBService.get()).toEqual(identity);
    const a = first.settingsDBService,
      b = other.settingsDBService;
    expect(await a.getStored()).toBeNull();
    const initial = await a.get();
    created = initial.created_at;
    expect(initial.updated_at).toBe(created);
    await first.preferencesDBService.set({ ...key, value: { a: [false, null, "ok"] }, sync: "personal" });
    await a.update({ teams_enabled: true });
    await b.update({ sessions_widget_enabled: true });
    expect(await a.get()).toMatchObject({
      teams_enabled: true,
      sessions_widget_enabled: true,
      managed_extensions_enabled: false,
    });
    first.db.exec(
      "CREATE TRIGGER refusal BEFORE INSERT ON preferences WHEN new.key='managed_extensions_enabled' BEGIN SELECT RAISE(ABORT,'refused'); END",
    );
    await expect(a.update({ teams_enabled: false, managed_extensions_enabled: true })).rejects.toThrow("refused");
  }
  using reopened = openCore(root, "existing");
  expect(await reopened.environmentDBService.get()).toEqual(identity);
  expect(await reopened.settingsDBService.getStored()).toMatchObject({
    created_at: created,
    teams_enabled: true,
    managed_extensions_enabled: false,
    sessions_widget_enabled: true,
  });
  const db = reopened.preferencesDBService;
  expect((await db.get(key))?.value).toEqual({ a: [false, null, "ok"] });
  expect(await db.remove(key)).toBeTrue();
  expect(await db.remove(key)).toBeFalse();
});

test("project defaults preserve explicit nulls, delete cascades owned preferences and refuses installed projects", async () => {
  using core = openCore(home(), "create");
  const projects = core.projectsDBService,
    prefs = core.preferencesDBService;
  const key = { scope: "project", scope_id: "p", extension_id: "", key: "theme" } as const;
  const item = { ...key, value: "dark", sync: "device", project_id: "p" } as const;
  await expect(prefs.set(item)).rejects.toThrow();
  const p = await projects.create({ id: "p", name: "One Project" });
  expect(p.shorthand).toBe("OP");
  await prefs.set(item);
  await prefs.set({ ...item, value: "light" });
  expect((await prefs.list(key)).map((row) => row.value)).toEqual(["light"]);
  await projects.setDefaults("p", { default_agent_id: "a", default_agent_model: "b" });
  await projects.setDefaults("p", { default_agent_id: null });
  expect(await projects.update("p", { name: "Renamed" })).toMatchObject({
    shorthand: "OP",
    name: "Renamed",
    default_agent_id: null,
    default_agent_model: "b",
  });
  const attached = await attach(core);
  await expect(projects.hardDelete("p")).rejects.toThrow();
  expect(await prefs.get(key)).not.toBeNull();
  await core.extensionInstancesDBService.remove(attached.id);
  expect(await projects.remove("p")).toBeTrue();
  expect(await projects.remove("p")).toBeFalse();
  expect(await projects.list()).toEqual([]);
  expect(await projects.update("p", { name: "Hidden" })).toBeNull();
  expect(await projects.hardDelete("p")).toEqual({ extensionInstances: [] });
  expect(await prefs.get(key)).toBeNull();
  expect(await projects.hardDelete("p")).toBeNull();
});

test("foreign WAL recovery cannot run during admission", () => {
  const root = home(),
    path = join(root, "core.sqlite");
  const suffixes = ["", "-wal", "-shm"];
  const snapshot = () => suffixes.map((s) => readFileSync(path + s));
  // Process exit may cleanly checkpoint the database on Linux. Capture
  // a committed, uncheckpointed generation with no active writes.
  let interrupted: Buffer[];
  {
    using db = new Database(path, { create: true });
    db.exec(
      "PRAGMA journal_mode=WAL;PRAGMA wal_autocheckpoint=0;CREATE TABLE foreign_log(value);INSERT INTO foreign_log VALUES(42)",
    );
    interrupted = snapshot();
  }
  expect(interrupted[1]!.length).toBeGreaterThan(32);
  for (const [i, suffix] of suffixes.entries()) writeFileSync(path + suffix, interrupted[i]!);
  const before = snapshot();
  expect(() => openCore(root, "existing")).toThrow("Unknown core format");
  expect(snapshot().every((v, i) => v.equals(before[i]))).toBeTrue();
  using recovered = new Database(path, { readwrite: true });
  expect(recovered.query("SELECT value FROM foreign_log").get()).toEqual({ value: 42 });
});

test("installed projects stay discoverable when a soft delete is attempted", async () => {
  using core = openCore(home(), "create");
  await core.projectsDBService.create({ id: "p", name: "One" });
  await attach(core);
  await expect(core.projectsDBService.remove("p")).rejects.toThrow();
  expect(await core.projectsDBService.get("p")).not.toBeNull();
});

test("project preferences cannot detach or transfer to a different project on update", async () => {
  using core = openCore(home(), "create");
  const prefs = core.preferencesDBService,
    projects = core.projectsDBService;
  await projects.create({ id: "p", name: "One" });
  await projects.create({ id: "q", name: "Two" });
  const value = {
    scope: "project",
    scope_id: "p",
    extension_id: "",
    key: "test",
    sync: "device",
    value: true,
  } as const;
  await prefs.set({ ...value, project_id: "p" });
  await prefs.set({ ...value, value: false });
  expect((await prefs.get(value))?.project_id).toBe("p");
  await expect(prefs.set({ ...value, project_id: "q" })).rejects.toThrow();
  await projects.hardDelete("p");
  await projects.create({ id: "p", name: "Another" });
  expect(await prefs.get(value)).toBeNull();
});

test("instance and device owners use the project lifetime, personal preferences remain independent", async () => {
  using core = openCore(home(), "create");
  await core.projectsDBService.create({ id: "p", name: "One" });
  const prefs = core.preferencesDBService;
  const item = {
    scope: "project",
    scope_id: 'project-extension:["p","ext"]',
    extension_id: "ext",
    key: "test",
    value: 1,
    sync: "team",
  } as const;
  await expect(prefs.set(item)).rejects.toThrow("Unknown extension instance");
  const attached = await attach(core);
  const saved = { ...item, scope_id: attached.id, extension_id: "sample.test" };
  expect((await prefs.set(saved)).project_id).toBe("p");
  await expect(prefs.set({ ...saved, extension_id: "another" })).rejects.toThrow();
  const device = { ...item, scope: "device", scope_id: "p", sync: "device" } as const;
  const user = { ...item, scope: "user", scope_id: "p", sync: "personal" } as const;
  await prefs.set(device);
  await prefs.set(user);
  core.db.run("DELETE FROM installed");
  await core.projectsDBService.hardDelete("p");
  expect(await prefs.get(saved)).toBeNull();
  expect(await prefs.get(device)).toBeNull();
  expect((await prefs.get(user))?.value).toBe(1);
});

test("late device writes after project deletion cannot recreate detached preferences", async () => {
  using core = openCore(home(), "create");
  await core.projectsDBService.create({ id: "gone", name: "One" });
  const input = {
    scope: "device",
    scope_id: "gone",
    extension_id: "ext",
    key: "test",
    value: 1,
    sync: "device",
  } as const;
  await core.preferencesDBService.set(input);
  await core.projectsDBService.hardDelete("gone");
  await expect(core.preferencesDBService.set(input)).rejects.toThrow();
  await core.projectsDBService.create({ id: "gone", name: "Two" });
  expect(await core.preferencesDBService.get(input)).toBeNull();
});

test("removing the final value removes the owner in the same transaction", async () => {
  using core = openCore(home(), "create");
  const prefs = core.preferencesDBService;
  const input = { scope: "user", scope_id: "me", extension_id: "ext", key: "one", value: 1, sync: "personal" } as const;
  const other = { ...input, key: "two" };
  const count = () => core.db.query("SELECT COUNT(*) AS n FROM preference_owners").get();
  await prefs.set(input);
  await prefs.set(other);
  expect(await prefs.remove(input)).toBeTrue();
  expect(count()).toEqual({ n: 1 });
  core.db.run(
    "CREATE TRIGGER refusal BEFORE DELETE ON preference_owners BEGIN SELECT RAISE(ABORT,'owner refusal'); END",
  );
  await expect(prefs.remove(other)).rejects.toThrow("owner refusal");
  expect((await prefs.get(other))?.value).toBe(1);
  core.db.run("DROP TRIGGER refusal");
  expect(await prefs.remove(other)).toBeTrue();
  expect(count()).toEqual({ n: 0 });
});
