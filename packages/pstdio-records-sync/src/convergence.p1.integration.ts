import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import {
  between,
  type Change,
  flatten,
  LocalOrderer,
  newId,
  type Save,
  type SaveOutcome,
  textEdit,
} from "pstdio-records";
import { openUpdate } from "pstdio-sync/encryption";
import { openCluster, recordsFixture } from "./relay.fixture";
import { decodeBatch } from "./wire";

setDefaultTimeout(60_000);
const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const value = (cluster: Awaited<ReturnType<typeof openCluster>>, device: number, id: string) =>
  cluster.devices[device]!.replica.store.get(id)?.val;

test("three real relay devices merge independent paths, refuse stale atomic groups, and retain deletes", async () => {
  const cluster = await openCluster(fixture);
  const [a, b, c] = cluster.devices;
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "original", priority: 1, status: "open" });
    await cluster.settle();
    await b!.link.disconnect();
    b!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "offline", "/assignee": "Bob" } }]);
    a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "current" } }]);
    c!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/priority": 2 } }]);
    await Promise.all([a!.link.synchronize(), c!.link.synchronize()]);
    await b!.link.connect();
    await cluster.settle();
    for (let index = 0; index < 3; index++)
      expect(value(cluster, index, "ticket")).toMatchObject({ title: "current", priority: 2, assignee: "Bob" });

    await b!.link.disconnect();
    const stale = b!.replica.save(
      [{ id: "ticket", kind: "test/ticket", set: { "/title": "conditional", "/priority": 9 } }],
      { conditional: true },
    );
    a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "newer" } }]);
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(await b!.replica.outcome(stale.id)).toMatchObject({ status: "refused" });
    for (let index = 0; index < 3; index++)
      expect(value(cluster, index, "ticket")).toMatchObject({ title: "newer", priority: 2 });

    await b!.link.disconnect();
    b!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "edit after delete" } }]);
    a!.replica.save([{ id: "ticket", kind: "test/ticket", del: true }]);
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(cluster.devices.every(({ replica }) => replica.store.get("ticket")?.vdeleted)).toBe(true);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

test("text, positions, refs, live atomic groups, and folded offline saves converge", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  try {
    a!.replica.saveValue("note", "test/ticket", { body: "hello world", priority: 0 });
    a!.replica.saveValue("peer", "test/ticket", { priority: 0 });
    await cluster.settle();
    await b!.link.disconnect();
    a!.replica.save([
      {
        id: "note",
        kind: "test/ticket",
        text: { "/body": textEdit(a!.replica.textState("note", "/body"), "hello brave world", 1001) },
      },
    ]);
    b!.replica.save([
      {
        id: "note",
        kind: "test/ticket",
        text: { "/body": textEdit(b!.replica.textState("note", "/body"), "hello world!", 2002) },
      },
    ]);
    await b!.link.connect();
    await cluster.settle();
    expect(value(cluster, 0, "note")?.body).toBe("hello brave world!");
    expect(value(cluster, 1, "note")?.body).toBe("hello brave world!");

    let torn = false;
    const stop = b!.replica.on(() => {
      if (value(cluster, 1, "note")?.priority !== value(cluster, 1, "peer")?.priority) torn = true;
    });
    for (let index = 1; index <= 25; index++)
      a!.replica.save([
        { id: "note", kind: "test/ticket", set: { "/priority": index } },
        { id: "peer", kind: "test/ticket", set: { "/priority": index } },
      ]);
    await cluster.settle();
    stop();
    expect(torn).toBe(false);
    await b!.link.disconnect();
    for (let index = 0; index < 1000; index++)
      b!.replica.save([{ id: "note", kind: "test/ticket", set: { "/offline": index } }]);
    expect(b!.replica.pendingCount()).toBeLessThan(101);
    const position = between(null, null, "test-device", 1);
    b!.replica.save([
      { id: "note", kind: "test/ticket", set: { "/position": position, "/links": { "related:peer": true } } },
    ]);
    await b!.link.connect();
    await cluster.settle();
    expect(value(cluster, 0, "note")?.offline).toBe(999);
    expect(a!.replica.store.refs("peer", "in")).toEqual([{ src: "note", role: "related", dst: "peer" }]);
    expect(value(cluster, 0, "note")?.position).toBe(value(cluster, 1, "note")?.position);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

test("a new device adopts bucket pages and local-only data joins without losing pending edits", async () => {
  const cluster = await openCluster(fixture, 1);
  const a = cluster.devices[0]!;
  try {
    for (let index = 0; index < 20; index++)
      a.replica.saveValue(`item-${index}`, "test/ticket", { title: `remote-${index}`, priority: index });
    await cluster.settle();
    const started = performance.now();
    expect(await a.link.buildLatestState()).toBe(true);
    console.info({ recordsSyncPhase: "state published", elapsedMs: performance.now() - started });
    const b = await cluster.add(false);
    b.replica.orderer = new LocalOrderer();
    b.replica.online = true;
    b.replica.saveValue("local", "test/ticket", { title: "local" });
    b.replica.online = false;
    b.replica.save([{ id: "local", kind: "test/ticket", set: { "/title": "pending survives" } }]);
    b.replica.orderer = b.link;
    await b.link.connect();
    console.info({ recordsSyncPhase: "joining device connected", elapsedMs: performance.now() - started });
    await cluster.settle();
    console.info({ recordsSyncPhase: "joining device settled", elapsedMs: performance.now() - started });
    expect(value(cluster, 0, "local")?.title).toBe("pending survives");
    expect(value(cluster, 1, "item-10")?.title).toBe("remote-10");
    expect(b.replica.meta().manifest).not.toBeNull();
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

type Cluster = Awaited<ReturnType<typeof openCluster>>;
const seedOne = (cluster: Cluster) => {
  const documents = cluster.context.sync.documents;
  const original = documents.appendUpdate;
  type Wire = Parameters<typeof original>;
  const accepted = new Map<string, [Wire[0], Wire[1], Wire[2]]>();
  const submitted = new Map<string, Save>();
  const publications: { device: number; through: number }[] = [];
  const duplicates: { device: number; sequence: number; duplicate: boolean }[] = [];
  const generations = [0, 0, 0];
  const saves: { device: number; save: Save; generation: number }[] = [];
  const observed = new Map<string, SaveOutcome>();
  const outcomes = { synced: 0, refused: 0, dropped: 0, unconfirmed: 0, observedBeforeRestart: 0 };
  const attempts = {
    disconnect: 0,
    reconnect: 0,
    restart: 0,
    duplicate: 0,
    onlineDuplicate: 0,
    writes: 0,
    delete: 0,
    priority: 0,
    tags: 0,
    unset: 0,
    conditional: 0,
  };
  let latestSequence = 0;
  let publishedThrough = 0;
  let acceptedUpdates = 0;
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const offline = new Set<number>();
  // Retain the accepted encrypted envelope, not a pending save which resend() may no longer have.
  documents.appendUpdate = async (...args) => {
    const batch = await decodeBatch(await openUpdate(cluster.space, args[0].documentId, args[2]), 0);
    const result = await original(...args);
    if (!result.duplicate) {
      acceptedUpdates++;
      latestSequence = Math.max(latestSequence, result.sequence);
      for (const save of batch.saves) {
        // History stores the effective folded draft under each alias, without duplicating aliases inside it.
        const draft = JSON.parse(JSON.stringify({ ...save, supersedes: undefined })) as Save;
        for (const id of [save.id, ...(save.supersedes ?? [])]) submitted.set(id, draft);
      }
      if (!accepted.has(args[1].deviceId)) accepted.set(args[1].deviceId, structuredClone([args[0], args[1], args[2]]));
    }
    return result;
  };
  // The reference relay hints after 150 accepted updates. Production defaults stay unchanged.
  const compact = () => {
    if (latestSequence - publishedThrough < 150) return;
    const device = cluster.devices.findIndex(({ replica }, index) => !offline.has(index) && replica.online);
    if (device < 0) return;
    return (async () => {
      const entry = cluster.devices[device]!;
      if (await entry.link.buildLatestState()) {
        publishedThrough = entry.replica.meta().manifestUpTo;
        publications.push({ device, through: publishedThrough });
      }
    })();
  };
  const observe = (device: number, id: string) => {
    void cluster.devices[device]!.replica.outcome(id).then((outcome) => {
      if (outcome) observed.set(id, outcome);
    });
  };
  const reattach = (device: number) => {
    // A replacement may apply a pre-restart pending save; retain only actual results across its next restart.
    for (const entry of saves)
      if (entry.device === device && !observed.has(entry.save.id)) observe(device, entry.save.id);
  };
  const write = (device: number, step: number, id: string, k: number) => {
    let change: Change;
    attempts.writes++;
    if (k < 0.05) {
      attempts.delete++;
      change = { id, kind: "test/ticket", del: true };
    } else if (k < 0.5) {
      attempts.priority++;
      change = { id, kind: "test/ticket", set: { "/priority": step } };
    } else {
      attempts.tags++;
      if (k > 0.9) attempts.unset++;
      change = {
        id,
        kind: "test/ticket",
        set: { [`/tags/t${step % 7}`]: step % 2 === 0 },
        unset: k > 0.9 ? ["/assignee"] : undefined,
      };
    }
    if (k > 0.95) attempts.conditional++;
    const replica = cluster.devices[device]!.replica;
    const save = replica.save([change], { conditional: k > 0.95 });
    if (!save.id.endsWith(":noop")) {
      saves.push({ device, save, generation: generations[device]! });
      observe(device, save.id);
    }
  };
  const replay = async (device: number) => {
    attempts.duplicate++;
    if (offline.has(device)) return;
    attempts.onlineDuplicate++;
    await cluster.devices[device]!.link.synchronize();
    const wire = accepted.get(cluster.devices[device]!.replica.device);
    expect(wire, "the online device has an accepted encrypted update to replay").toBeDefined();
    const result = await documents.appendUpdate(...wire!);
    duplicates.push({ device, ...result });
  };
  const report = () => ({
    recordsSyncSeed: 1,
    records: 60,
    steps: 1500,
    attempts,
    acceptedUpdates,
    compactionThresholdUpdates: 150,
    publications,
    duplicateReplayBoundary: "relay documents.appendUpdate with an accepted encrypted envelope",
    duplicateReplays: duplicates,
    nonnoopSaves: saves.length,
    checkedOutcomes: outcomes,
    devices: cluster.devices.map(({ replica }) => ({
      online: replica.online,
      pending: replica.pendingCount(),
      sequence: replica.meta().appliedSeq,
      quarantined: replica.meta().quarantined,
      records: [...replica.store.scanAll()].length,
    })),
  });
  const restore = () => {
    documents.appendUpdate = original;
  };
  return {
    rnd,
    offline,
    attempts,
    generations,
    saves,
    observed,
    submitted,
    outcomes,
    publications,
    compact,
    write,
    replay,
    reattach,
    report,
    restore,
  };
};

const exerciseSeedOne = async (cluster: Cluster, run: ReturnType<typeof seedOne>, ids: string[]) => {
  // Keep RNG consumption and branch order identical to sync-lab/test/bug-classes.test.ts seed 1.
  for (let step = 0; step < 1500; step++) {
    const device = Math.floor(run.rnd() * 3);
    const x = run.rnd();
    if (x < 0.01 && !run.offline.has(device)) {
      run.attempts.disconnect++;
      await cluster.devices[device]!.link.disconnect();
      run.offline.add(device);
    } else if (x < 0.03 && run.offline.has(device)) {
      run.attempts.reconnect++;
      await cluster.devices[device]!.link.connect();
      run.offline.delete(device);
    } else if (x < 0.035) {
      run.attempts.restart++;
      await cluster.restart(device);
      run.reattach(device);
      run.generations[device] = run.generations[device]! + 1;
      run.offline.delete(device);
    } else if (x < 0.04) {
      await run.replay(device);
    } else {
      const id = ids[Math.floor(run.rnd() * ids.length)]!;
      run.write(device, step, id, run.rnd());
    }
    const publication = run.compact();
    if (publication) await publication;
    if (step % 50 === 0) await Bun.sleep(1);
  }
};

const settleSeedOne = async (cluster: Cluster, run: ReturnType<typeof seedOne>) => {
  for (const device of run.offline) await cluster.devices[device]!.link.connect();
  run.offline.clear();
  const deadline = Date.now() + 60_000;
  for (;;) {
    const publication = run.compact();
    if (publication) await publication;
    const settled =
      cluster.devices.every(({ replica }) => replica.online && replica.pendingCount() === 0) &&
      new Set(cluster.devices.map(({ replica }) => replica.meta().appliedSeq)).size === 1;
    if (settled) return;
    if (Date.now() > deadline)
      throw new Error(
        `Seed one settle timeout: ${JSON.stringify(
          cluster.devices.map(({ replica }) => ({
            online: replica.online,
            pending: replica.pendingCount(),
            meta: replica.meta(),
          })),
        )}`,
      );
    await Bun.sleep(5);
  }
};

const checkSeedOneOutcomes = async (cluster: Cluster, run: ReturnType<typeof seedOne>) => {
  for (const { device, save, generation } of run.saves.slice(-200)) {
    const replica = cluster.devices[device]!.replica;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timed = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Outcome deadline exceeded for ${save.id}`)), 2000);
      });
      const current = await Promise.race([replica.outcome(save.id), timed]);
      const result = current ?? run.observed.get(save.id);
      const retained = replica.store.outcome(save.id);
      const restarted = run.generations[device] !== generation;
      if (!result) {
        expect(restarted, `a non-restarted save needs an actual outcome: ${save.id}`).toBe(true);
        expect(retained?.status, `missing durable outcome for ${save.id}`).toBe("unconfirmed");
        run.outcomes.unconfirmed++;
      } else {
        run.outcomes[result.status]++;
        if (result.dropped?.length) run.outcomes.dropped++;
        if (!current) run.outcomes.observedBeforeRestart++;
      }
      if (!result || result.status === "refused" || result.dropped?.length) {
        const detail = retained?.detail as { save?: Save } | undefined;
        const submitted = run.submitted.get(save.id);
        expect(submitted, `missing accepted effective draft for ${save.id}`).toBeDefined();
        expect(detail?.save, `incorrect recoverable draft for ${save.id}`).toEqual(submitted);
      }
    } finally {
      clearTimeout(timer);
    }
  }
};

test("seed one converges through real relay restarts and duplicate updates with recoverable outcomes", async () => {
  const cluster = await openCluster(fixture);
  const run = seedOne(cluster);
  try {
    const ids: string[] = [];
    const author = cluster.devices[0]!.replica;
    for (let index = 0; index < 60; index++) {
      const id = newId("t_");
      ids.push(id);
      author.save([
        {
          id,
          kind: "test/ticket",
          set: flatten({
            title: `t${index}`,
            status: "todo",
            priority: 2,
            assignee: null,
            project: null,
            pos: between(null, null, author.device, index + 1),
            updatedAt: Date.now(),
            tags: {},
            labels: [],
            links: {},
          }),
        },
      ]);
      await author.store.durable();
    }
    await cluster.settle();
    await exerciseSeedOne(cluster, run, ids);
    await settleSeedOne(cluster, run);
    const canonical = cluster.devices.map(({ replica }) =>
      [...replica.store.scanAll()]
        .map((record) => ({
          id: record.id,
          kind: record.kind,
          deleted: record.deleted,
          value: record.canon ?? record.val,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(canonical[0]).toHaveLength(60);
    expect(canonical[1]).toEqual(canonical[0]);
    expect(canonical[2]).toEqual(canonical[0]);
    for (const { replica } of cluster.devices) {
      expect(replica.online).toBe(true);
      expect(replica.pendingCount()).toBe(0);
      expect(replica.meta().quarantined).toEqual([]);
    }
    expect(new Set(cluster.devices.map(({ replica }) => replica.meta().appliedSeq)).size).toBe(1);
    await checkSeedOneOutcomes(cluster, run);
    expect(cluster.errors).toEqual([]);
  } finally {
    console.info(run.report());
    run.restore();
    await cluster.close();
  }
}, 120_000);
