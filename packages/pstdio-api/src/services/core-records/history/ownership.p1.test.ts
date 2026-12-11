import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { HistorySourceOwner } from "pstdio-db/sqlite";
import { historyFixture } from "./history.fixture";

const alice: HistorySourceOwner = { managerOrigin: "https://manager.example/team/a", accountId: "user-a" };
const bob: HistorySourceOwner = { ...alice, accountId: "user-b" };
const otherManager: HistorySourceOwner = { ...alice, managerOrigin: "https://manager.example/team/b" };

test("published session, queue and workspace sources keep their account claim across logout, local edits and restart", async () => {
  const state = await historyFixture();
  try {
    await state.register("p", alice.accountId, alice.managerOrigin);
    const bytes = Buffer.from("Alice private transcript");
    const file = await state.file("transcript", bytes);
    state.local.sessions.createQueued({
      id: "s",
      project_id: "p",
      title: "Alice session",
      session_file_id: file.id,
      prompt: "Alice queued follow-up",
    });
    state.local.workspaces.create({ id: "w", project_id: "p", name: "Alice workspace", workspace_shorthand: "WS1" });
    const publisher = state.publisher({ owner: alice });
    await publisher.drain();
    await publisher.close();
    state.local.sessions.archive("s");
    state.local.workspaces.update("w", { name: "Alice changed while logged out" });
    const pending = state.local.history.pending();
    await state.reopen();
    for (const owner of [bob, otherManager]) {
      await state.register("p", owner.accountId, owner.managerOrigin);
      await state.publisher({ owner }).drain();
      const history = state.query({ owner });
      expect(await history.session("s")).toBeUndefined();
      expect(await history.transcript("s")).toBeUndefined();
      expect(await history.queue("s")).toEqual([]);
      expect(await history.workspace("w")).toBeUndefined();
      expect(state.local.history.pending()).toEqual(pending);
    }
    await state.register("p", alice.accountId, alice.managerOrigin);
    await state.publisher({ owner: alice }).drain();
    const history = state.query({ owner: alice });
    expect((await history.session("s"))?.row.archived).toBe(true);
    expect((await history.workspace("w"))?.row.name).toBe("Alice changed while logged out");
    expect(await new Response(await history.transcript("s")).text()).toBe(bytes.toString());
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});

for (const kind of ["session", "workspace"] as const) {
  test(`an unpublished ${kind} claim survives its first failed Records commit and cannot be adopted by a later login`, async () => {
    const state = await historyFixture();
    let sqlite: Database | undefined;
    try {
      const bytes = Buffer.from(`Unpublished Alice ${kind} bytes`);
      const file = await state.file("unpublished", bytes);
      if (kind === "session")
        state.local.sessions.create({
          id: "source",
          project_id: "p",
          title: "Unpublished Alice",
          session_file_id: file.id,
        });
      else
        state.local.workspaces.create({
          id: "source",
          project_id: "p",
          name: "Unpublished Alice",
          workspace_shorthand: "WS1",
          startup_log_file_id: file.id,
        });
      sqlite = new Database(await state.privateDatabase());
      sqlite.exec(
        "CREATE TRIGGER deny_first_history BEFORE INSERT ON items WHEN NEW.kind IN ('core/history-session', 'core/history-workspace') BEGIN SELECT RAISE(ABORT, 'first publication denied'); END",
      );
      const publisher = state.publisher();
      await expect(publisher.drain()).rejects.toThrow("first publication denied");
      await publisher.close();
      sqlite.exec("DROP TRIGGER deny_first_history");
      sqlite.close();
      sqlite = undefined;
      if (kind === "session") state.local.sessions.archive("source");
      else state.local.workspaces.update("source", { name: "Changed while logged out" });
      const pending = state.local.history.pending();
      await state.reopen();
      await state.register("p", "user-b");
      await state.publisher({ owner: { managerOrigin: "https://manager.example", accountId: "user-b" } }).drain();
      const other = state.query({ owner: { managerOrigin: "https://manager.example", accountId: "user-b" } });
      expect(await other.session("source")).toBeUndefined();
      expect(await other.workspace("source")).toBeUndefined();
      expect(state.local.history.pending()).toEqual(pending);
      await state.publisher().drain();
      expect(state.local.history.pending()).toEqual([]);
      const stream =
        kind === "session" ? await state.query().transcript("source") : await state.query().startupLog("source");
      expect(await new Response(stream).text()).toBe(bytes.toString());
    } finally {
      sqlite?.close();
      await state.close();
    }
  });
}
