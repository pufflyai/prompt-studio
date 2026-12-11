import { expect, test } from "bun:test";
import { createSqliteSessionLocalService } from "pstdio-db/sqlite";
import { historyFixture } from "./core-records/history/history.fixture";

test("an accepted active follow-up is journaled with its queue insertion and publishes after restart", async () => {
  const state = await historyFixture();
  try {
    const sessions = createSqliteSessionLocalService(state.connection.db);
    await sessions.create({ id: "s", project_id: "p", title: "Active follow-up", agent: "test" });
    await state.publisher().drain();
    expect(state.local.history.pending()).toEqual([]);
    const inserted = await sessions.insertEntryForActive({
      id: "s",
      prompt: "Persist this follow-up",
      request_kind: "follow_up",
    });
    expect(inserted?.session_id).toBe("s");
    expect(state.local.history.pending()).toHaveLength(1);
    await state.reopen();
    expect((await state.publisher().drain()).acknowledged).toBe(1);
    expect(await state.query().queue("s")).toMatchObject([{ prompt: "Persist this follow-up" }]);
  } finally {
    await state.close();
  }
});
