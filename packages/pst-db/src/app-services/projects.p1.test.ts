import { afterEach, expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { installed_extension_sources, project_extensions } from "../db/schemas.sqlite";
import { createSqliteProjectsAppService } from "./projects";

const connections: Array<ReturnType<typeof openSqliteDatabase>> = [];
afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});
const setup = () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  connections.push(connection);
  return { connection, projects: createSqliteProjectsAppService(connection.db) };
};

test("project pages preserve exclusions, cursor scope and stable defaults", async () => {
  const { projects } = setup();
  for (const id of ["a", "b", "c", "d"]) await projects.create({ id, name: id.toUpperCase() });
  const updated = await projects.setDefaults("a", { default_agent_id: "agent", default_agent_model: "model" });
  expect(updated).toMatchObject({ id: "a", default_agent_id: "agent", default_agent_model: "model" });
  await projects.update("a", { name: "Renamed" });
  expect((await projects.get("a"))?.shorthand).toBe("A");
  const first = await projects.query({ limit: 1 }, ["b"]);
  expect(first.rows.map(({ id }) => id)).toEqual(["a"]);
  const next = await projects.query({ limit: 1, cursor: first.nextCursor ?? undefined }, ["b"]);
  expect(next.rows.map(({ id }) => id)).toEqual(["c"]);
  const foreign = Buffer.from(JSON.stringify({ scope: "sessions", id: "c" })).toString("base64url");
  expect((await projects.query({ limit: 1, cursor: foreign })).rows[0]?.id).toBe("a");
  expect(await projects.setDefaults("missing", { default_agent_id: null })).toBeNull();
});

test("project deletion returns committed child identities without removing other projects", async () => {
  const { connection, projects } = setup();
  const first = await projects.create({ id: "a", name: "A" });
  const kept = await projects.create({ id: "b", name: "B" });
  const stamp = new Date().toISOString();
  connection.db
    .insert(installed_extension_sources)
    .values({
      id: "source",
      install_name: "lab",
      extension_id: "test.lab",
      display_name: "Lab",
      source_kind: "local_path",
      source_path: "/extensions/lab",
      created_at: stamp,
      updated_at: stamp,
    })
    .run();
  connection.db
    .insert(project_extensions)
    .values(
      [first, kept].map(({ id }) => ({
        project_id: id,
        extension_ref: "source",
        created_at: stamp,
        updated_at: stamp,
      })),
    )
    .run();
  const removed = await projects.hardDelete(first.id);
  expect(removed?.extensionInstances).toHaveLength(1);
  expect(removed?.extensionInstances[0]).toMatchObject({
    id: 'project-extension:["a","source"]',
    installed_extension_id: "source",
    scope_type: "project",
    scope_id: "a",
  });
  expect(await projects.get(first.id)).toBeNull();
  expect(await projects.get(kept.id)).not.toBeNull();
  expect(await projects.hardDelete("missing")).toBeNull();
});
