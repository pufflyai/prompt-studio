import { expect, test } from "bun:test";
import { createSqliteProjectsService } from "../sqlite-services/projects";
import { openSqliteDatabase } from "./connection.sqlite";

test("session admission receipts stay device-local, preserve key ownership and leave with their project", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    createSqliteProjectsService(connection.db).create({ id: "p", name: "Project" });
    const insert = connection.sqlite.query(`INSERT INTO session_submissions
      (project_id, owner_id, extension_id, key, fingerprint, device_id, session_id, queue_position, created_at)
      VALUES ('p', ?, 'tool', ?, 'fingerprint', 'device', 'session', 1, '2026-12-11T12:00:00.000Z')`);
    insert.run("owner", "submission");
    expect(() => insert.run("owner", "submission")).toThrow();
    insert.run("other-owner", "submission");
    expect(connection.sqlite.query("SELECT count(*) AS count FROM session_submissions").get()).toEqual({ count: 2 });
    expect(
      connection.sqlite.query("SELECT status, assistant_message_ids FROM session_submissions LIMIT 1").get(),
    ).toEqual({
      status: "queued",
      assistant_message_ids: "[]",
    });
    createSqliteProjectsService(connection.db).hardDelete("p");
    expect(connection.sqlite.query("SELECT count(*) AS count FROM session_submissions").get()).toEqual({ count: 0 });
  } finally {
    connection.close();
  }
});
