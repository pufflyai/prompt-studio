import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { historyFixture } from "./history.fixture";
import { historyItemId } from "./identity";

for (const restart of [false, true]) {
  test(`an unchanged history revision recovers from canceled asset publication${restart ? " after restart" : " on the next drain"}`, async () => {
    const state = await historyFixture();
    let sqlite: Database | undefined;
    try {
      const owner = state.owner();
      const assets = state.records.forAssets(owner);
      // Establish the real immutable-byte directory without depending on the manager's private owner encoding.
      await assets.stage({ operationId: "existing-immutable-asset", source: new Blob(["existing immutable bytes"]) });
      const projectRoot = join(state.root, "storage", "asset-bytes", Buffer.from("p").toString("base64url"));
      const directories = await readdir(projectRoot);
      if (directories.length !== 1) throw new Error("Expected one private asset namespace");
      const versions = join(projectRoot, directories[0], "versions");
      const retained = join(state.root, "retained-versions");
      await rename(versions, retained);
      await writeFile(versions, "temporary publication obstruction");
      const bytes = Buffer.from("unchanged captured transcript");
      const file = await state.file("transcript", bytes);
      state.local.sessions.create({
        id: "s",
        project_id: "p",
        title: "Retry unchanged revision",
        session_file_id: file.id,
      });
      const revision = state.local.history.pending()[0].revision;
      const publisher = state.publisher();
      // Inspecting a child of the obstructing file fails with ENOTDIR.
      // Creating the directory first reports EEXIST instead.
      await expect(publisher.drain()).rejects.toMatchObject({
        code: expect.stringMatching(/^(ENOTDIR|EEXIST)$/),
        path: expect.stringContaining(versions),
      });
      expect(state.local.history.pending()[0].revision).toBe(revision);
      expect(await state.query().session("s")).toBeUndefined();
      sqlite = new Database(await state.privateDatabase());
      const cancelled = sqlite
        .query<{ save: string }, []>("SELECT save FROM outcomes WHERE status = 'asset-cancelled'")
        .get();
      if (!cancelled) throw new Error("Expected the failed stage to have a durable cancellation receipt");
      const operationId = cancelled.save.slice("asset:core:".length);
      expect((await assets.getTransfer(operationId))?.status).toBe("cancelled");
      await rm(versions);
      await rename(retained, versions);
      await expect(
        assets.stage({ operationId, source: new Blob([bytes], { type: "application/json" }) }),
      ).rejects.toThrow("cancelled");
      sqlite.close();
      sqlite = undefined;
      if (restart) await state.reopen();
      expect(state.local.history.pending()[0].revision).toBe(revision);
      await (restart ? state.publisher() : publisher).drain();
      expect(state.local.history.pending()).toEqual([]);
      expect((await state.query().session("s"))?.revision).toBe(revision);
      expect(await new Response(await state.query().transcript("s")).text()).toBe(bytes.toString());
    } finally {
      sqlite?.close();
      await state.close();
    }
  });
}

test("an app acknowledgement failure retains admitted transcript bytes and replays the same durable Records operation", async () => {
  const state = await historyFixture();
  try {
    const bytes = Buffer.from("already durable private transcript");
    const file = await state.file("admitted", bytes);
    state.local.sessions.create({
      id: "s",
      project_id: "p",
      title: "Durable before acknowledgement",
      session_file_id: file.id,
    });
    state.connection.sqlite.exec(
      "CREATE TRIGGER deny_history_ack BEFORE DELETE ON meta WHEN OLD.key LIKE 'history:dirty:%' BEGIN SELECT RAISE(ABORT, 'app acknowledgement denied'); END",
    );
    await expect(state.publisher().drain()).rejects.toThrow("app acknowledgement denied");
    expect(state.local.history.pending()).toHaveLength(1);
    const id = historyItemId("session", "device-a", "s");
    const before = await state.records.forOwner(state.owner()).get(id);
    expect(before).toBeDefined();
    expect(await new Response(await state.query().transcript("s")).text()).toBe(bytes.toString());
    state.connection.sqlite.exec("DROP TRIGGER deny_history_ack");
    await state.reopen();
    await state.publisher().drain();
    const after = await state.records.forOwner(state.owner()).get(id);
    expect(after?.rev).toBe(before?.rev);
    expect(after?.value.transcript).toEqual(before?.value.transcript);
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});
