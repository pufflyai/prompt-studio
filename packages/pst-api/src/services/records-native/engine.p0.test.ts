import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { textEdit } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";

test("native completed intent, real pending Save, visible rows and certificate commit together", async () => {
  const f = await nativeEngineFixture();
  const reader = new Database(f.store.path, { readonly: true });
  try {
    const opened = await f.openNative("clean-lineage");
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "X"));
    const result = await f.engine.submit({
      context: opened.context,
      update,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(result.kind).toBe("ready");
    expect(f.replica.pendingCount()).toBe(1);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcX");
    expect(reader.query<{ n: number }, []>("SELECT count(*) AS n FROM pending").get()?.n).toBe(1);
    const rows = reader
      .query<{ expected: string }, []>(
        "SELECT expected FROM staged WHERE json_extract(expected, '$.native.type') = 'native-carrier'",
      )
      .all();
    expect(rows.length).toBe(1);
    expect(rows[0]!.expected).not.toContain(update);
    expect(rows[0]!.expected).not.toContain(opened.state);
    expect(rows[0]!.expected).not.toContain('"abcX"');
    const duplicate = await f.engine.submit({
      context: opened.context,
      update,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(duplicate.kind).toBe("ready");
    expect(f.replica.pendingCount()).toBe(1);
    expect(duplicate.kind === "ready" && result.kind === "ready" && duplicate.save.id === result.save.id).toBe(true);
  } finally {
    reader.close();
    await f.close();
  }
});

test("an unexposed injected dependency holds clean native intent while generic writes continue", async () => {
  const f = await nativeEngineFixture();
  try {
    const clean = await f.openNative("clean-B");
    const before = f.replica.meta().appliedPos;
    const predecessor = f.replica.save(
      [
        {
          id: f.binding.itemId,
          kind: f.binding.kind,
          set: { "/title": "conditional" },
          text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcN", 31) },
        },
      ],
      { conditional: true },
    );
    const heldClock = f.store.idx.db
      .query<{ generation: number }, []>("SELECT generation FROM rm_clock WHERE id=1")
      .get()?.generation;
    const exposed = await f.openNative("dependent-A");
    const exposedFrame = nativeFrame(exposed.state, exposed.context.writer.clientID, (text) =>
      text.insert(text.length, "A"),
    );
    expect(
      (
        await f.engine.submit({
          context: exposed.context,
          update: exposedFrame,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
        })
      ).kind,
    ).toBe("held");
    const cleanFrame = nativeFrame(clean.state, clean.context.writer.clientID, (text) => text.insert(3, "B"));
    expect(
      (
        await f.engine.submit({
          context: clean.context,
          update: cleanFrame,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
        })
      ).kind,
    ).toBe("held");
    expect(f.replica.pendingCount()).toBe(1);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcN");
    expect(
      f.store.idx.db.query<{ generation: number }, []>("SELECT generation FROM rm_clock WHERE id=1").get()?.generation,
    ).toBe(heldClock);
    f.replica.save([{ id: "generic-progress", kind: f.binding.kind, set: { "/title": "progress" } }]);
    await f.store.durable();
    expect(f.store.get("generic-progress")?.val.title).toBe("progress");
    expect(f.replica.pendingCount()).toBe(2);

    const remoteSequence = f.replica.meta().appliedSeq + 1;
    f.replica.applyBatches([
      {
        seq: remoteSequence,
        device: "remote",
        counter: 1,
        saves: [
          {
            id: "remote-title",
            device: "remote",
            base: before,
            at: 1,
            changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "remote" } }],
          },
        ],
      },
    ]);
    const assigned = await f.assign();
    f.replica.applyBatches([
      { seq: remoteSequence + 1, device: f.replica.device, counter: assigned.counter, saves: assigned.saves },
    ]);
    expect((await f.replica.outcome(predecessor.id))?.status).toBe("refused");
    expect(f.replica.pendingCount()).toBe(0);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    expect(
      (
        await f.engine.submit({
          context: exposed.context,
          update: exposedFrame,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
        })
      ).kind,
    ).toBe("retired");
    const ready = await f.engine.submit({
      context: clean.context,
      update: cleanFrame,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(ready.kind).toBe("ready");
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcB");
    expect(f.store.get("generic-progress")?.val.title).toBe("progress");
  } finally {
    await f.close();
  }
});

test("failed native SQL publication leaves no pending/cache state or carrier certificate", async () => {
  const f = await nativeEngineFixture();
  try {
    const opened = await f.openNative("failed-commit");
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "X"));
    f.store.idx.db.exec(
      "CREATE TEMP TRIGGER reject_native_write BEFORE INSERT ON items WHEN NEW.id = 'example:item' BEGIN SELECT RAISE(ABORT, 'native write failed'); END",
    );
    await expect(
      f.engine.submit({ context: opened.context, update, signer: f.signer, admission: f.admission, memberSequence: 1 }),
    ).rejects.toThrow("native write failed");
    expect(f.replica.pendingCount()).toBe(0);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    const count = f.store.idx.db
      .query<{ n: number }, []>(
        "SELECT count(*) AS n FROM staged WHERE json_extract(expected, '$.native.type') = 'native-carrier'",
      )
      .get()?.n;
    expect(count).toBe(0);
    f.store.idx.db.exec("DROP TRIGGER reject_native_write");
    f.replica.save([{ id: "after-failure", kind: f.binding.kind, set: { "/title": "still writable" } }]);
    await f.store.durable();
    expect(f.store.get("after-failure")?.val.title).toBe("still writable");
  } finally {
    await f.close();
  }
});

test("an existing native writer can extend newly accepted remote text history", async () => {
  const f = await nativeEngineFixture();
  try {
    const opened = await f.openNative("live-writer");
    const meta = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: meta.appliedSeq + 1,
        device: "remote",
        counter: 1,
        saves: [
          {
            id: "remote-text",
            device: "remote",
            base: meta.appliedPos,
            at: 1,
            changes: [
              {
                id: f.binding.itemId,
                kind: f.binding.kind,
                text: { "/body": textEdit(opened.state, "abcR", 31) },
              },
            ],
          },
        ],
      },
    ]);
    await f.store.durable();
    const update = nativeFrame(
      f.replica.textState(f.binding.itemId, "/body")!,
      opened.context.writer.clientID,
      (text) => text.insert(4, "X"),
    );
    const result = await f.engine.submit({
      context: opened.context,
      update,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(result.kind).toBe("ready");
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcRX");
  } finally {
    await f.close();
  }
});
