import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createProjectTable, sqliteProjects } from "./projects";

test("project discovery applies deletion and exclusion before cursor pagination", async () => {
  using db = new Database(":memory:", { strict: true });
  createProjectTable(db);
  for (const id of ["b", "a", "c", "d", "e"])
    db.run("INSERT INTO projects(id,name,shorthand,created_at,updated_at,deleted_at) VALUES(?,?,?,'time','time',?)", [
      id,
      id,
      id,
      id === "b" ? "deleted" : null,
    ]);
  const projects = sqliteProjects(db);
  const first = await projects.query({ limit: 1 }, ["a", "d"]);
  expect(first.rows.map((row) => row.id)).toEqual(["c"]);
  const last = await projects.query({ limit: 1, cursor: first.nextCursor! }, ["a", "d"]);
  expect(last.rows.map((row) => row.id)).toEqual(["e"]);
  expect(last.nextCursor).toBeNull();
  expect(await projects.get("b")).toBeNull();
  expect(await projects.get("e")).toEqual(last.rows[0]!);
});
