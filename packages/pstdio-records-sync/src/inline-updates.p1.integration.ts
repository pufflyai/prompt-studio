import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { Client } from "pg";
import { startRelay } from "pstdio-relay/testing";
import { sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import type { LiveServerMessage } from "pstdio-sync-contracts";
import { inlineUpdateMaxBytes, syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { encode } from "./wire";

setDefaultTimeout(60_000);
const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("small committed live updates become durable without a receiver document read", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  const fetch = globalThis.fetch;
  const token = (await b!.link.options.access()).token;
  const reader = new Database(b!.replica.store.path, { readonly: true });
  let reads = 0;
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "before" });
    await cluster.settle();
    await setImmediate();
    globalThis.fetch = ((input, init) => {
      const address = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (/\/documents\/[^/]+\/read$/.test(address) && headers.get("authorization") === `Bearer ${token}`) reads++;
      return fetch(input, init);
    }) as typeof fetch;
    const observed = Promise.withResolvers<string>();
    const release = b!.replica.on((event) => {
      if (event.origin !== "remote" || b!.replica.store.get("ticket")?.val.title !== "after") return;
      const row = reader.query<{ val: string }, []>("SELECT val FROM items WHERE id = 'ticket'").get();
      observed.resolve(JSON.parse(row!.val).title);
    });
    a!.replica.saveValue("ticket", "test/ticket", { title: "after" });
    expect(await observed.promise).toBe("after");
    release();
    expect(reads).toBe(0);
    const previousState = b!.replica.meta().relayStateId;
    expect(await a!.link.buildLatestState()).toBe(true);
    await until(() => b!.replica.meta().relayStateId !== previousState, "live-3 new-state metadata fallback");
    expect(reads).toBeGreaterThan(0);
    expect(b!.replica.store.get("ticket")?.val.title).toBe("after");
    expect(cluster.errors).toEqual([]);
  } finally {
    globalThis.fetch = fetch;
    reader.close();
    await cluster.close();
  }
});

const alterReceiver = async (
  cluster: Awaited<ReturnType<typeof openCluster>>,
  transform: (message: LiveServerMessage) => LiveServerMessage,
) => {
  const receiver = cluster.devices[1]!;
  const connect = cluster.context.live.connect;
  cluster.context.live.connect = (identity) => {
    const connection = connect(identity);
    if (identity.deviceId !== receiver.replica.device) return connection;
    return {
      ...connection,
      open(socket) {
        connection.open({
          send: (data) => socket.send(JSON.stringify(transform(JSON.parse(String(data))))),
          close: (code) => socket.close(code),
        });
      },
    };
  };
  await receiver.link.disconnect();
  await receiver.link.connect();
  await cluster.settle();
  return () => {
    cluster.context.live.connect = connect;
  };
};

const receiverReads = async (cluster: Awaited<ReturnType<typeof openCluster>>, onRead?: () => void) => {
  const token = (await cluster.devices[1]!.link.options.access()).token;
  const fetch = globalThis.fetch;
  let count = 0;
  globalThis.fetch = ((input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (/\/documents\/[^/]+\/read$/.test(url) && headers.get("authorization") === `Bearer ${token}`) {
      count++;
      onRead?.();
    }
    return fetch(input, init);
  }) as typeof fetch;
  return {
    count: () => count,
    reset: () => {
      count = 0;
    },
    close: () => {
      globalThis.fetch = fetch;
    },
  };
};

test("lost, gapped and corrupt optional payloads catch up through canonical HTTP without quarantine", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  let mode = "normal";
  const restore = await alterReceiver(cluster, (message) => {
    if (message.type !== "changed" || !("update" in message) || !message.update) return message;
    if (mode === "lost") {
      const { update: _update, ...metadata } = message;
      return metadata;
    }
    if (mode === "gap") return { ...message, update: { ...message.update, sequence: message.lastSequence + 1 } };
    if (mode === "corrupt") return { ...message, update: { ...message.update, payload: "AA==" } };
    if (mode === "oversize")
      return {
        ...message,
        update: { ...message.update, payload: Buffer.alloc(inlineUpdateMaxBytes + 1).toString("base64") },
      };
    return message;
  });
  const reads = await receiverReads(cluster);
  try {
    for (const next of ["lost", "gap", "corrupt", "oversize"]) {
      mode = next;
      reads.reset();
      a!.replica.saveValue("ticket", "test/ticket", { title: next });
      await until(() => b!.replica.store.get("ticket")?.val.title === next);
      await b!.replica.store.durable();
      expect(reads.count()).toBeGreaterThan(0);
      expect(b!.replica.meta().quarantined).toEqual([]);
      await a!.link.synchronize();
      await setImmediate();
    }
    expect(cluster.errors).toEqual([]);
  } finally {
    reads.close();
    restore();
    await cluster.close();
  }
});

test("semantically invalid live hints fall back before writing and apply the valid canonical update", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  let hint: Awaited<ReturnType<typeof sealUpdate>> | undefined;
  const restore = await alterReceiver(cluster, (message) => {
    if (!hint || message.type !== "changed" || !("update" in message) || !message.update) return message;
    return { ...message, update: { ...message.update, updateId: hint.updateId, payload: hint.payload } };
  });
  const store = b!.replica.store;
  let atRead: { sequence: number; title: unknown; count: number; quarantined: number[] } | undefined;
  const reads = await receiverReads(cluster, () => {
    atRead ??= {
      sequence: b!.replica.meta().appliedSeq,
      title: store.get("ticket")?.val.title,
      count: store.count(),
      quarantined: b!.replica.meta().quarantined,
    };
  });
  const snapshot = () => atRead;
  try {
    for (const [label, change] of [
      ["kind", { id: "ticket", kind: "bad", set: { "/title": "invalid" } }],
      ["pointer", { id: "ticket", kind: "test/ticket", set: { "/bad~2": "invalid" } }],
      ["text", { id: "ticket", kind: "test/ticket", text: { "/body": "AA==" } }],
    ] as const) {
      await cluster.settle();
      const before = {
        sequence: b!.replica.meta().appliedSeq,
        title: store.get("ticket")?.val.title,
        count: store.count(),
        quarantined: [],
      };
      const meta = a!.replica.meta();
      const device = a!.replica.device;
      hint = await sealUpdate(
        cluster.space,
        await cluster.space.documentId("records-v2"),
        encode({
          device,
          counter: meta.counter + 1,
          saves: [{ id: crypto.randomUUID(), device, base: meta.appliedPos, at: 0, changes: [change] }],
        }),
        [],
      );
      atRead = undefined;
      reads.reset();
      a!.replica.saveValue("ticket", "test/ticket", { title: label });
      await until(() => store.get("ticket")?.val.title === label);
      expect(reads.count()).toBeGreaterThan(0);
      expect(snapshot()).toEqual(before);
      expect(b!.replica.meta().quarantined).toEqual([]);
      expect(cluster.errors).toEqual([]);
    }
  } finally {
    reads.close();
    restore();
    await cluster.close();
  }
});

test("a busy receiver falls back for subsequent bodies and abort fences its retained body", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  const store = b!.replica.store;
  const durable = store.durable.bind(store);
  let gate: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let entered = Promise.withResolvers<void>();
  store.durable = () => {
    const blocked = gate;
    if (!blocked) return durable();
    entered.resolve();
    return blocked.promise.then(durable);
  };
  let reads: Awaited<ReturnType<typeof receiverReads>> | undefined;
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "before" });
    await cluster.settle();
    await setImmediate();
    reads = await receiverReads(cluster);
    gate = Promise.withResolvers<void>();
    a!.replica.saveValue("ticket", "test/ticket", { title: "first" });
    await entered.promise;
    await a!.link.synchronize();
    a!.replica.saveValue("ticket", "test/ticket", { title: "second" });
    await a!.link.synchronize();
    const release = gate;
    gate = undefined;
    release.resolve();
    await until(() => store.get("ticket")?.val.title === "second");
    expect(reads.count()).toBeGreaterThan(0);
    await cluster.settle();
    await setImmediate();

    entered = Promise.withResolvers<void>();
    gate = Promise.withResolvers<void>();
    a!.replica.saveValue("ticket", "test/ticket", { title: "aborted" });
    await entered.promise;
    const stopped = b!.link.disconnect();
    const cancelled = gate;
    gate = undefined;
    cancelled.resolve();
    await stopped;
    expect(store.get("ticket")?.val.title).toBe("second");
    await b!.link.connect();
    await cluster.settle();
    expect(store.get("ticket")?.val.title).toBe("aborted");
    expect(b!.replica.meta().quarantined).toEqual([]);
    expect(cluster.errors).toEqual([]);
  } finally {
    gate?.resolve();
    store.durable = durable;
    reads?.close();
    await cluster.close();
  }
});

test("fast-only receivers retain byte accounting and schedule ordinary latest-state compaction", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  const random = Math.random;
  let reads: Awaited<ReturnType<typeof receiverReads>> | undefined;
  let atPublication: number | undefined;
  const stop = cluster.context.sync.watch((change) => {
    if (change.stateId !== null && atPublication === undefined) atPublication = reads?.count();
  });
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "before" });
    await cluster.settle();
    await setImmediate();
    b!.link.options.compact = true;
    Math.random = () => 0;
    reads = await receiverReads(cluster);
    for (let index = 0; index < 50 && b!.replica.meta().manifestUpTo === 0; index++) {
      const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(24 * 1024))).toString("hex");
      a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/noise": noise } }]);
      await until(() => b!.replica.store.get("ticket")?.val.noise === noise);
      await setImmediate();
    }
    await until(() => b!.replica.meta().manifestUpTo > 0, "automatic compaction after inline bytes");
    // The automatic publisher's own preflight is the first receiver document read.
    expect(atPublication).toBe(1);
    expect(b!.replica.meta().quarantined).toEqual([]);
    expect(cluster.errors).toEqual([]);
  } finally {
    stop();
    reads?.close();
    Math.random = random;
    await cluster.close();
  }
});

test("only fresh successful HTTP-v2 append commits include unreferenced update bytes", async () => {
  const context = await fixture.context();
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const documentId = crypto.randomUUID();
  const controller = new AbortController();
  const base = {
    origin: server.url.origin,
    space: { projectId: context.scope.workbenchId, spaceOwner: null },
    documentId,
    token: async () => context.token,
    signal: controller.signal,
  };
  const modern = createDocumentRelay({ ...base, protocolVersion: 2 });
  const legacy = createDocumentRelay({ ...base, protocolVersion: 1 });
  const notices: Parameters<typeof context.live.changed>[0][] = [];
  const stop = context.sync.watch((change) => notices.push(change));
  const database = new Client({ connectionString: fixture.relayDatabaseUrl });
  let connected = false;
  const envelope = (blobIds: string[] = []) => ({ updateId: crypto.randomUUID(), payload: "AA==", blobIds });
  try {
    await database.connect();
    connected = true;
    const first = envelope();
    const receipt = await modern.update(first);
    expect(notices[0]?.update).toMatchObject({
      sequence: receipt.sequence,
      updateId: first.updateId,
      payload: first.payload,
    });
    expect(await modern.update(first)).toMatchObject({ duplicate: true });
    expect(notices.length).toBe(1);
    await legacy.update(envelope());
    expect(notices.at(-1)?.update).toBeUndefined();
    const address = { projectKey: notices[0]!.projectKey, spaceOwner: null, documentId };
    await context.sync.documents.appendUpdate(
      address,
      { accountId: context.scope.accountId, deviceId: context.environmentId },
      envelope(),
    );
    expect(notices.at(-1)?.update).toBeUndefined();
    const blobId = crypto.randomUUID();
    await modern.blobs!.put(blobId, new Uint8Array([1, 2, 3]));
    await modern.update(envelope([blobId]));
    expect(notices.at(-1)?.update).toBeUndefined();
    await database.query(
      "CREATE FUNCTION reject_inline_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'commit refused'; END $$; CREATE TRIGGER reject_inline_commit BEFORE INSERT ON relay_sync_updates FOR EACH ROW EXECUTE FUNCTION reject_inline_commit()",
    );
    const count = notices.length;
    const response = await fetch(
      new URL(
        syncPath({
          kind: "document",
          projectId: context.scope.workbenchId,
          spaceOwner: null,
          documentId,
          operation: "updates",
        }),
        server.url,
      ),
      {
        method: "POST",
        headers: { authorization: `Bearer ${context.token}`, [syncProtocolHeader]: "2" },
        body: JSON.stringify(envelope()),
      },
    );
    expect(response.status).toBe(503);
    await response.body?.cancel();
    expect(notices.length).toBe(count);
  } finally {
    if (connected)
      await database
        .query(
          "DROP TRIGGER IF EXISTS reject_inline_commit ON relay_sync_updates; DROP FUNCTION IF EXISTS reject_inline_commit()",
        )
        .catch(() => {});
    await database.end();
    stop();
    controller.abort();
    await server.stop(true);
    await context.close();
  }
});
