import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

test("resource cleanup receipts page by identity, reject stale acknowledgements and leave with their project", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    for (const id of ["p", "q"]) local.projects.create({ id, name: id });
    const change = { kind: "session" as const, id: "source", projectId: "p" };
    const first = local.resourceRemovals.enqueue(change);
    local.resourceRemovals.enqueue({ kind: "workspace", id: "other", projectId: "q" });
    expect(local.resourceRemovals.pending({ limit: 1 })).toHaveLength(1);
    expect(local.resourceRemovals.pending({ limit: 200, entity: change }).map(({ key }) => key)).toEqual([first]);
    expect(local.resourceRemovals.ack(first, { ...change, projectId: "q" })).toBe(false);
    expect(local.resourceRemovals.ack(first, change)).toBe(true);
    const latest = local.resourceRemovals.enqueue(change);
    expect(local.resourceRemovals.ack(first, change)).toBe(false);
    expect(local.resourceRemovals.pending({ limit: 200, entity: change }).map(({ key }) => key)).toEqual([latest]);
    local.projects.hardDelete("p");
    expect(local.resourceRemovals.pending({ limit: 200 }).map(({ change }) => change.projectId)).toEqual(["q"]);
  } finally {
    connection.close();
  }
});
