import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqliteExtensionOwners, extensionInstanceOwnerQuery } from "./extension-owner";

test("bug class 6: actual project setting owner resolution seeks both primary indexes", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    const installed = local.extensions.register({
      install_name: "planner",
      extension_id: "pstdio.planner",
      display_name: "Planner",
      source_kind: "local_path",
      source_path: "/fixture/planner",
    });
    local.extensions.enable("p", installed.id);
    const id = `project-extension:${JSON.stringify(["p", installed.id])}`;
    const query = extensionInstanceOwnerQuery(connection.db, id, "p")!;
    expect(createSqliteExtensionOwners(connection.db).resolveInstance(id, "p")).toEqual({
      projectId: "p",
      extensionId: "pstdio.planner",
    });
    const compiled = query.toSQL();
    const params = compiled.params.map((value) => {
      expect(typeof value).toBe("string");
      return String(value);
    });
    const plan = connection.sqlite
      .query<{ detail: string }, string[]>(`EXPLAIN QUERY PLAN ${compiled.sql}`)
      .all(...params)
      .map((row) => row.detail);
    expect(plan).toHaveLength(2);
    for (const detail of plan) {
      expect(detail).toMatch(/SEARCH .* USING (?:COVERING )?INDEX .*\(/);
      expect(detail).not.toMatch(/SCAN|TEMP B-TREE/);
    }
    console.info(JSON.stringify({ query: "project-setting-owner", plan }));
    local.extensions.removeProject("p", installed.id);
    expect(createSqliteExtensionOwners(connection.db).resolveInstance(id, "p")).toBeNull();
  } finally {
    connection.close();
  }
});
