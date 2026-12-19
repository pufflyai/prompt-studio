import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

test("transactional history capture selects only the first fifty shareable undispatched requests", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    local.sessions.create({ id: "s", project_id: "p", title: "Queue" });
    for (let i = 0; i < 75; i++) {
      local.queue.create({ session_id: "s", prompt: `question-${i}`, request_kind: "question_response" });
      local.queue.create({
        session_id: "s",
        prompt: `steered-${i}`,
        steering_delivery_json: { id: "delivery", runStartedAt: "run" },
      });
      local.queue.create({ session_id: "s", prompt: `dispatched-${i}`, dispatch_started_at: new Date().toISOString() });
      local.queue.create({ session_id: "s", prompt: `shared-${i}`, request_kind: i % 2 ? "follow_up" : "start" });
    }
    const change = local.history.pending()[0]!;
    const capture = local.history.capture("session", "s", change.revision, {
      managerOrigin: "https://manager.example",
      accountId: "alice",
    })!;
    if (capture.kind !== "session") throw new Error("Wrong source kind");
    expect(capture.entries).toHaveLength(50);
    expect(capture.entries.map(({ prompt }) => prompt)).toEqual(Array.from({ length: 50 }, (_, i) => `shared-${i}`));
  } finally {
    connection.close();
  }
});
