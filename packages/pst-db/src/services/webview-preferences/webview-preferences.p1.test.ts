import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createDb } from "../../db/connection.pglite";
import { preferences, projects } from "../../db/schemas.pg";
import { createProjectsDBService } from "../projects/projects";
import { createWebviewPreferencesDBService } from "./webview-preferences";

test("project deletion removes project webview preferences and preserves personal preferences", async () => {
  const { db, close } = await createDb({ path: ":memory:" });
  try {
    const project = await createProjectsDBService(db).create({ name: "Preferences project" });
    const service = createWebviewPreferencesDBService(db);
    const key = { extension_id: "example.preferences", name: "range", scope_type: "project", scope_id: project.id };
    const user = { ...key, scope_type: "user", scope_id: "" };
    await service.set({ ...key, value_json: "project choice" });
    await service.set({ ...user, value_json: "personal choice" });
    await db.delete(projects).where(eq(projects.id, project.id));
    expect(await service.get(key)).toBeUndefined();
    expect(await service.get(user)).toBe("personal choice");
  } finally {
    await close();
  }
});

test("server preferences share values across clients and isolate owners and scopes", async () => {
  const { db, close } = await createDb({ path: ":memory:" });
  try {
    const first = createWebviewPreferencesDBService(db);
    const second = createWebviewPreferencesDBService(db);
    const key = { extension_id: "acme.a", name: "lastRange", scope_type: "user", scope_id: "" };
    await first.set({ ...key, value_json: "now-6h" });
    expect(await second.get(key)).toBe("now-6h");
    expect(await second.get({ ...key, extension_id: "acme.b" })).toBeUndefined();
    expect(await second.get({ ...key, scope_type: "project", scope_id: "p1" })).toBeUndefined();
    await second.set({ ...key, value_json: { nested: [true, "now-24h"] } });
    expect(await first.get(key)).toEqual({ nested: [true, "now-24h"] });
  } finally {
    await close();
  }
});

test("preference writes enforce value and owner limits atomically", async () => {
  const { db, close } = await createDb({ path: ":memory:" });
  try {
    const service = createWebviewPreferencesDBService(db);
    const key = { extension_id: "acme.a", name: "large", scope_type: "user", scope_id: "" };
    await expect(service.set({ ...key, value_json: "a".repeat(16385) })).rejects.toThrow("preference_too_large");
    for (let index = 0; index < 16; index++)
      await service.set({ ...key, name: String(index), value_json: "a".repeat(16382) });
    await expect(service.set({ ...key, value_json: "extra" })).rejects.toThrow("preference_too_large");
    expect(await service.get(key)).toBeUndefined();
    await service.set({ ...key, name: "0", value_json: "smaller" });
    await service.set({ ...key, value_json: "extra" });
    expect(await service.get(key)).toBe("extra");
  } finally {
    await close();
  }
});

test("device preferences stay on this device, apart from project values, and leave with the project", async () => {
  const { db, close } = await createDb({ path: ":memory:" });
  try {
    const project = await createProjectsDBService(db).create({ name: "Device preferences" });
    const service = createWebviewPreferencesDBService(db);
    const device = { extension_id: "acme.canvas", name: "view", scope_type: "device", scope_id: project.id };
    const shared = { ...device, scope_type: "project" };
    await service.set({ ...device, value_json: { zoom: 2 } });
    await service.set({ ...shared, value_json: { zoom: 1 } });
    expect(await service.get(device)).toEqual({ zoom: 2 });
    expect(await service.get(shared)).toEqual({ zoom: 1 });
    const rows = await db.select().from(preferences).where(eq(preferences.extension_id, device.extension_id));
    expect(rows.map((row) => [row.scope, row.sync, row.project_id]).sort()).toEqual([
      ["device", "device", project.id],
      ["project", "team", project.id],
    ]);
    // Device values count toward the extension's 256 KiB budget.
    for (let index = 0; index < 15; index++)
      await service.set({ ...device, name: String(index), value_json: "a".repeat(16382) });
    await expect(service.set({ ...device, name: "extra", value_json: "a".repeat(16382) })).rejects.toThrow(
      "preference_too_large",
    );
    await db.delete(projects).where(eq(projects.id, project.id));
    expect(await service.get(device)).toBeUndefined();
  } finally {
    await close();
  }
});
