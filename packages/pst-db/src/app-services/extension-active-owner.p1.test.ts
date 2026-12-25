import { expect, spyOn, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqliteExtensionOwners, extensionActiveOwnerQuery } from "./extension-owner";
import { projectExtensionId } from "./instance-row";

test("runtime record ownership follows the actual enabled provider and refuses ambiguous providers", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    const register = (name: string) =>
      local.extensions.register({
        install_name: name,
        extension_id: "pstdio.planner",
        display_name: "Planner",
        source_kind: "local_path",
        source_path: `/fixture/${name}`,
      });
    const previous = register("planner");
    local.extensions.enable("p", previous.id);
    const owners = createSqliteExtensionOwners(connection.db);
    expect(owners.resolveActive("p", "pstdio.planner")).toEqual({
      projectId: "p",
      extensionId: "pstdio.planner",
      installedExtensionId: previous.id,
      extensionInstanceId: projectExtensionId("p", previous.id),
    });
    local.extensions.setEnabled("p", previous.id, false);
    expect(owners.resolveActive("p", "pstdio.planner")).toBeNull();
    const next = register("planner-next");
    local.extensions.enable("p", next.id);
    expect(owners.resolveActive("p", "pstdio.planner")?.installedExtensionId).toBe(next.id);
    local.extensions.setEnabled("p", previous.id, true);
    expect(() => owners.resolveActive("p", "pstdio.planner")).toThrow("Multiple enabled extension providers");
  } finally {
    connection.close();
  }
});

test("bug class 6: active record owner resolution seeks the canonical identity and project membership indexes", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const compiled = extensionActiveOwnerQuery(connection.db, "p", "pstdio.planner").toSQL();
    const bindings = compiled.params.map((value) => {
      if (typeof value !== "string" && typeof value !== "number") throw new Error("Unexpected owner query binding");
      return value;
    });
    const plan = connection.sqlite
      .query<{ detail: string }, (string | number)[]>(`EXPLAIN QUERY PLAN ${compiled.sql}`)
      .all(...bindings)
      .map((row) => row.detail);
    console.info(JSON.stringify({ query: "active-record-owner", plan }));
    expect(plan.join("\n")).toContain("installed_ext_identity_idx");
    expect(plan.join("\n")).toContain("project_id=? AND extension_ref=?");
    expect(plan.join("\n")).not.toMatch(/SCAN (?:TABLE )?(?:extensions|project_extensions)\b|TEMP B-TREE/);
  } finally {
    connection.close();
  }
});

test("catalog guards reuse compiled statements and read current project membership on each check", () => {
  const connection = openSqliteDatabase({ home: ":memory:" });
  try {
    const local = createSqliteCoreServices(connection.db);
    const owners = createSqliteExtensionOwners(connection.db);
    local.projects.create({ id: "p", name: "One" });
    local.projects.create({ id: "q", name: "Two" });
    const tool = local.extensions.register({
      install_name: "notes",
      extension_id: "pstdio.notes",
      display_name: "Notes",
      source_kind: "local_path",
      source_path: "/fixture/notes",
    });
    local.extensions.enable("p", tool.id);
    const selects = spyOn(connection.db, "select");
    try {
      for (let i = 0; i < 10; i++) {
        const id = i % 2 ? "p" : "q";
        expect(local.projects.get(id)?.name).toBe(i % 2 ? "One" : "Two");
        expect(owners.resolveActive(id, "pstdio.notes")?.projectId).toBe(i % 2 ? "p" : undefined);
        expect(owners.resolveActive(id, "pstdio.planner")).toBeNull();
      }
      expect(selects.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      selects.mockRestore();
    }
  } finally {
    connection.close();
  }
});
