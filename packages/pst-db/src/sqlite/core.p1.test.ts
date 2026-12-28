import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCore } from "./core";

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
  core.db.run("INSERT INTO installed VALUES('p','planner')");
  await expect(projects.hardDelete("p")).rejects.toThrow();
  expect(await prefs.get(key)).not.toBeNull();
  core.db.run("DELETE FROM installed");
  expect(await projects.remove("p")).toBeTrue();
  expect(await projects.remove("p")).toBeFalse();
  expect(await projects.list()).toEqual([]);
  expect(await projects.update("p", { name: "Hidden" })).toBeNull();
  expect(await projects.hardDelete("p")).toEqual({ extensionInstances: [] });
  expect(await prefs.get(key)).toBeNull();
  expect(await projects.hardDelete("p")).toBeNull();
});
