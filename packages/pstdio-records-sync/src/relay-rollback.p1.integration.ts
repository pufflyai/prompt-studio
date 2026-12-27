import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "pg";
import { createDocumentRelay } from "pst-sync/relay";
import { publishLatestState } from "./latest-state";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { readRemote } from "./remote-reader";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const tables = ["relay_sync_documents", "relay_sync_states", "relay_sync_updates"] as const;
type Snapshot = Record<(typeof tables)[number], Record<string, unknown>[]>;

const captureRelay = async (database: Client, documentId: string) => {
  const saved = {} as Snapshot;
  for (const table of tables)
    saved[table] = (await database.query(`SELECT * FROM ${table} WHERE "documentId" = $1`, [documentId])).rows;
  return saved;
};
const replaceRelay = async (database: Client, documentId: string, saved?: Snapshot) => {
  await database.query("BEGIN");
  try {
    for (const table of [...tables].reverse())
      await database.query(`DELETE FROM ${table} WHERE "documentId" = $1`, [documentId]);
    if (saved)
      for (const table of tables)
        await database.query(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json)`, [
          JSON.stringify(saved[table]),
        ]);
    await database.query("COMMIT");
  } catch (error) {
    await database.query("ROLLBACK");
    throw error;
  }
};

for (const mode of ["same-epoch", "no-state-backward", "state-disappeared"] as const)
  test(`a ${mode} relay restore retains canonical data and pending edits until the known history returns`, async () => {
    const cluster = await openCluster(fixture, 1);
    const source = cluster.devices[0]!;
    const documentId = await cluster.space.documentId("records-v2");
    const database = new Client({ connectionString: fixture.relayDatabaseUrl });
    const fetch = globalThis.fetch;
    let uploads = 0;
    const expectedFailure = (error: unknown) =>
      String(error).includes("Relay canonical") ||
      (mode === "no-state-backward" && String(error).includes("Relay history has no complete latest state"));
    try {
      await database.connect();
      source.replica.saveValue("ticket", "test/ticket", { title: "base" });
      await cluster.settle();
      if (mode !== "no-state-backward") expect(await source.link.buildLatestState()).toBe(true);
      source.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "lost tail" } }]);
      await cluster.settle();
      source.replica.saveValue("unrelated", "test/ticket", { value: "later tail" });
      await cluster.settle();
      expect(source.replica.meta().appliedSeq).toBe(3);
      const saved = await captureRelay(database, documentId);
      await source.link.disconnect();
      const draft = source.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/priority": 7 } }], {
        conditional: true,
      });
      await source.replica.store.durable();
      const snapshot = () => ({
        meta: source.replica.meta(),
        pending: source.replica.store.pending(),
        records: [...source.replica.store.scanAll()],
      });
      const before = snapshot();
      let head = 1;
      if (mode === "state-disappeared") {
        await replaceRelay(database, documentId);
        const blank = await cluster.add();
        await until(() => blank.replica.online);
        expect(blank.replica.meta().relayStateId).toBeNull();
        for (let index = 0; index < 4; index++) {
          blank.replica.saveValue(`replacement-${index}`, "test/ticket", { value: index });
          await blank.link.synchronize();
        }
        expect(blank.replica.store.get("ticket")).toBeUndefined();
        head = 4;
        await blank.link.disconnect();
      } else {
        await database.query('DELETE FROM relay_sync_updates WHERE "documentId" = $1 AND sequence > 1', [documentId]);
        await database.query('UPDATE relay_sync_documents SET "lastSequence" = 1 WHERE "documentId" = $1', [
          documentId,
        ]);
        const fresh = await cluster.add();
        await until(() => fresh.replica.online);
        expect(fresh.replica.store.get("ticket")?.val.title).toBe("base");
        await fresh.link.disconnect();
      }
      const token = (await source.link.options.access()).token;
      globalThis.fetch = ((input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (url.endsWith("/updates") && headers.get("authorization") === `Bearer ${token}`) uploads++;
        return fetch(input, init);
      }) as typeof fetch;
      const relayHead = async () =>
        Number(
          (
            await database.query('SELECT "lastSequence" FROM relay_sync_documents WHERE "documentId" = $1', [
              documentId,
            ])
          ).rows[0].lastSequence,
        );
      await source.link.connect();
      expect(snapshot()).toEqual(before);
      expect(source.replica.online).toBe(false);
      expect(uploads).toBe(0);
      expect(await relayHead()).toBe(head);
      expect(cluster.errors.some(expectedFailure)).toBe(true);
      const failures = cluster.errors.length;
      await cluster.restart(0);
      expect(snapshot()).toEqual(before);
      expect(source.replica.online).toBe(false);
      expect(uploads).toBe(0);
      expect(await relayHead()).toBe(head);
      expect(cluster.errors.length).toBeGreaterThan(failures);

      await replaceRelay(database, documentId, saved);
      await source.link.synchronize();
      await until(() => source.replica.online && source.replica.pendingCount() === 0);
      expect(uploads).toBeGreaterThan(0);
      expect((await source.replica.outcome(draft.id))?.status).toBe("synced");
      expect(source.replica.store.get("ticket")?.val).toEqual({ title: "lost tail", priority: 7 });
      expect(source.replica.store.get("unrelated")?.val.value).toBe("later tail");
      const recovered = await cluster.add();
      await until(() => recovered.replica.online);
      expect(recovered.replica.store.get("ticket")?.val).toEqual({ title: "lost tail", priority: 7 });
      expect(cluster.errors.every(expectedFailure)).toBe(true);
    } finally {
      globalThis.fetch = fetch;
      await database.end();
      await cluster.close();
    }
  });

test("quarantine recovery preserves a later deletion through compaction and a fresh join", async () => {
  const cluster = await openCluster(fixture, 1);
  const publisher = cluster.devices[0]!;
  try {
    publisher.replica.saveValue("ticket", "test/ticket", { title: "before" });
    await cluster.settle();
    expect(await publisher.link.buildLatestState()).toBe(true);
    const base = publisher.replica.meta().manifest;
    // The next state covers a different bucket and reuses the original ticket page.
    publisher.replica.saveValue("other", "test/ticket", { title: "recovered" });
    await cluster.settle();
    await publisher.link.disconnect();
    const writer = await cluster.add();
    writer.replica.save([{ id: "ticket", kind: "test/ticket", del: true }]);
    await writer.link.synchronize();
    const reader = await cluster.add(false);
    const address = {
      origin: cluster.server.url.origin,
      space: cluster.space,
      documentId: await cluster.space.documentId("records-v2"),
      signal: AbortSignal.timeout(30_000),
    };
    const relay = createDocumentRelay({
      ...address,
      token: async () => cluster.context.token,
      protocolVersion: 2,
      documentFormat: 2,
    });
    // Only the reader misses sequence two. It still applies the deletion at three.
    const read = async (after: number) => {
      const result = await relay.read(after);
      if (result.status === "updates")
        for (const update of result.updates) if (update.sequence === 2) update.payload = "AA==";
      return result;
    };
    await readRemote({ ...address, relay: { ...relay, read }, replica: reader.replica });
    expect(reader.replica.meta()).toMatchObject({ appliedSeq: 3, manifest: base, quarantined: [2] });
    expect(reader.replica.store.get("ticket")?.deleted).toBe(true);

    expect(await publishLatestState({ ...address, relay, replica: publisher.replica }, base)).toBe(true);
    expect(publisher.replica.meta().pages).toMatchObject(reader.replica.meta().pages);
    expect(await reader.link.buildLatestState()).toBe(true);
    expect(reader.replica.meta()).toMatchObject({ appliedSeq: 3, manifestUpTo: 3, quarantined: [] });
    const fresh = await cluster.add();
    expect(fresh.replica.store.get("other")?.val.title).toBe("recovered");
    expect(fresh.replica.store.get("ticket")?.deleted).toBe(true);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);
