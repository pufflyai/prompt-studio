import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDocumentRelay } from "pst-sync/relay";
import { LocalOrderer, textEdit } from "pstdio-records";
import { prepareConvertedSpace } from "./cutover";
import { openCluster, recordsFixture } from "./relay.fixture";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const setup = async () => {
  const cluster = await openCluster(fixture, 0);
  const owner = await cluster.add(false);
  const { replica, link } = owner;
  const { space, server, context } = cluster;
  const legacyId = await space.documentId("legacy");
  const legacy = createDocumentRelay({
    origin: server.url.origin,
    space,
    documentId: legacyId,
    token: async () => context.token,
    signal: new AbortController().signal,
  });
  await legacy.update({ updateId: crypto.randomUUID(), blobIds: [], payload: "AA==" });
  replica.orderer = new LocalOrderer();
  replica.online = true;
  replica.saveValue("base", "test/ticket", { title: "converted" });
  replica.orderer = link;
  replica.online = false;
  replica.saveValue("pending", "test/ticket", { title: "only here" });
  const converted = {
    state: "converted",
    origin: server.url.origin,
    projectId: space.projectId,
    spaceOwner: null,
    owners: [{ documentId: legacyId, after: 1, skipped: false }],
  };
  replica.store.commit({ meta: { legacy: converted } });
  await replica.store.durable();
  return { cluster, replica, link, converted, owner };
};

test("a complete converted space founds at zero then uploads pending work in an ordinary batch", async () => {
  const { cluster, replica, link, owner } = await setup();
  try {
    await link.connect();
    expect(replica.meta()).toMatchObject({ epoch: 1, joined: true, legacy: null, appliedSeq: 1 });
    const peer = await cluster.add();
    expect(peer.replica.store.get("base")).toMatchObject({ rev: 0, val: { title: "converted" } });
    expect(peer.replica.store.get("pending")?.val.title).toBe("only here");
    await cluster.restart(0);
    expect(owner.replica.pendingCount()).toBe(0);
    expect(await cluster.relayHistory()).toEqual({ states: 1, updates: 1 });
  } finally {
    await cluster.close();
  }
}, 60_000);

test("a lagging or skipped owner never founds, publishes or loses pending work", async () => {
  const { cluster, replica, link, converted } = await setup();
  try {
    for (const owners of [[], [{ ...converted.owners[0]!, after: 0 }], [{ ...converted.owners[0]!, skipped: true }]]) {
      replica.store.commit({ meta: { legacy: { ...converted, owners } } });
      await replica.store.durable();
      await link.connect();
      expect(link.status()).toMatchObject({ downloaded: false, needsAttention: true, pending: true });
      expect(replica.meta().joined).toBe(false);
      expect(replica.store.get("pending")?.val.title).toBe("only here");
      expect(await cluster.relayHistory()).toEqual({ states: 0, updates: 0 });
      await link.disconnect();
    }
  } finally {
    await cluster.close();
  }
}, 60_000);

const loseFoundingReply = async ({ cluster, replica, converted }: Awaited<ReturnType<typeof setup>>) => {
  const { space, server, context } = cluster;
  const documentId = await space.documentId("records-v2");
  const input = { origin: server.url.origin, space, documentId, signal: new AbortController().signal };
  const token = async () => context.token;
  const relay = createDocumentRelay({ ...input, token, protocolVersion: 2, documentFormat: 2 });
  const result = await prepareConvertedSpace(
    {
      ...input,
      replica,
      relay: {
        ...relay,
        replace: async (envelope) => {
          if (!(await relay.replace(envelope))) throw new Error("expected first publication");
          throw new Error("reply lost");
        },
      },
    },
    token,
  ).catch((error) => error);
  expect(result).toMatchObject({ message: "reply lost" });
  expect(replica.meta().legacy).toMatchObject({ ...converted, foundingStateId: expect.any(String) });
};

test("a lost founding reply resumes from the exact published state without sending pending work twice", async () => {
  const local = await setup();
  const { cluster, replica, owner } = local;
  try {
    await loseFoundingReply(local);
    expect(replica.pendingCount()).toBe(1);
    await cluster.restart(0);
    expect(owner.replica.meta().legacy).toBeNull();
    expect(owner.replica.store.get("pending")?.val.title).toBe("only here");
    expect(await cluster.relayHistory()).toEqual({ states: 1, updates: 1 });
  } finally {
    await cluster.close();
  }
}, 60_000);

for (const scenario of ["new note", "tail collision", "page collision", "unknown ancestor", "later local edit"]) {
  test(`a lost founding reply with a pending text creation and a compacted peer handles ${scenario}`, async () => {
    const local = await setup();
    const { cluster, replica, owner } = local;
    try {
      const admission = { fingerprint: "create-note", result: { id: "note" } };
      const save = replica.save(
        [{ id: "note", kind: "test/ticket", text: { "/body": textEdit(undefined, "local text") } }],
        { id: "create-note", admission },
      );
      if (scenario === "later local edit") replica.saveValue("note", "test/ticket", { body: "edited again" });
      await loseFoundingReply(local);
      const peer = await cluster.add();
      const writePeerNote = () => peer.replica.saveValue("note", "test/ticket", { body: "peer text" });
      if (scenario === "page collision") writePeerNote();
      else peer.replica.saveValue("another", "test/ticket", { title: "remote" });
      await peer.link.synchronize();
      expect(await peer.link.buildLatestState()).toBe(true);
      if (scenario === "tail collision") {
        writePeerNote();
        await peer.link.synchronize();
      }
      if (scenario === "unknown ancestor") {
        peer.replica.saveValue("another", "test/ticket", { title: "second compaction" });
        await peer.link.synchronize();
        expect(await peer.link.buildLatestState()).toBe(true);
      }

      const before = replica.store.pending();
      await cluster.restart(0);
      if (scenario !== "new note" && scenario !== "tail collision") {
        expect(owner.link.status().needsAttention).toBe(true);
        expect(owner.replica.store.pending()).toEqual(before);
        expect(owner.replica.meta().legacy).not.toBeNull();
        expect(owner.replica.admission(save.id)).toEqual(admission);
        return;
      }
      expect(owner.replica.meta().legacy).toBeNull();
      await cluster.settle();
      const history = await cluster.relayHistory();
      await cluster.restart(0);
      expect(await cluster.relayHistory()).toEqual(history);
      expect(owner.replica.pendingCount()).toBe(0);
      expect(owner.replica.admission(save.id)).toEqual(admission);
      const collision = scenario === "tail collision";
      const fresh = await cluster.add();
      for (const device of [owner, peer, fresh])
        expect(device.replica.store.get("note")?.val.body).toBe(collision ? "peer text" : "local text");
      if (collision) {
        expect(await owner.replica.outcome(save.id)).toMatchObject({ status: "refused", code: "already_exists" });
        expect(owner.replica.store.outcome(save.id)?.detail).toMatchObject({ save });
      } else expect(await owner.replica.outcome(save.id)).toMatchObject({ status: "synced" });
      expect(cluster.errors).toEqual([]);
    } finally {
      await cluster.close();
    }
  }, 60_000);
}

test("a different founding state never turns a returning device's stale copy into new edits", async () => {
  const { cluster, replica, link } = await setup();
  try {
    const peer = await cluster.add(false);
    peer.replica.orderer = new LocalOrderer();
    peer.replica.online = true;
    peer.replica.saveValue("base", "test/ticket", { title: "peer" });
    peer.replica.online = false;
    peer.replica.orderer = peer.link;
    await peer.link.connect();
    await link.connect();
    expect(link.status()).toMatchObject({ downloaded: false, needsAttention: true, pending: true });
    expect(await link.buildLatestState()).toBe(false);
    expect(replica.store.get("base")?.val.title).toBe("converted");
    expect(replica.store.get("pending")?.val.title).toBe("only here");
    expect(peer.replica.store.get("base")?.val.title).toBe("peer");
    expect(await cluster.relayHistory()).toEqual({ states: 1, updates: 0 });
  } finally {
    await cluster.close();
  }
}, 60_000);

for (const lost of [false, true])
  test(`converted conditional saves stay atomic when a peer writes before delivery (lost reply ${lost})`, async () => {
    const { cluster, replica, owner } = await setup();
    try {
      const save = replica.save(
        [
          { id: "base", kind: "test/ticket", set: { "/title": "conditional" } },
          { id: "other", kind: "test/ticket", set: { "/title": "must not apply" } },
        ],
        { conditional: true },
      );
      await replica.store.durable();
      const { space, server, context } = cluster;
      const input = {
        origin: server.url.origin,
        space,
        documentId: await space.documentId("records-v2"),
        signal: new AbortController().signal,
      };
      const token = async () => context.token;
      const relay = createDocumentRelay({ ...input, token, protocolVersion: 2, documentFormat: 2 });
      const attempt = prepareConvertedSpace(
        {
          ...input,
          replica,
          relay: {
            ...relay,
            replace: async (envelope) => {
              const won = await relay.replace(envelope);
              if (won && lost) throw new Error("reply lost");
              return won;
            },
          },
        },
        token,
      );
      if (lost) await expect(attempt).rejects.toThrow("reply lost");
      else expect(await attempt).toBe(true);
      const peer = await cluster.add();
      peer.replica.saveValue("base", "test/ticket", { title: "peer" });
      await peer.link.synchronize();
      await cluster.restart(0);
      await cluster.settle();
      expect(await owner.replica.outcome(save.id)).toMatchObject({ status: "refused" });
      expect(owner.replica.store.get("base")?.val.title).toBe("peer");
      expect(peer.replica.store.get("other")).toBeUndefined();
      await cluster.restart(0);
      expect(await owner.replica.outcome(save.id)).toMatchObject({ status: "refused" });
    } finally {
      await cluster.close();
    }
  }, 60000);

test("returning devices with the same converted base join a peer's state and respect its tail", async () => {
  const { cluster, replica, link, owner } = await setup();
  try {
    const change = replica.save([{ id: "base", kind: "test/ticket", set: { "/title": "local" } }]);
    const peer = await cluster.add(false);
    peer.replica.orderer = new LocalOrderer();
    peer.replica.online = true;
    peer.replica.saveValue("base", "test/ticket", { title: "converted" });
    peer.replica.online = false;
    peer.replica.orderer = peer.link;
    await peer.link.connect();
    peer.replica.saveValue("base", "test/ticket", { title: "remote" });
    await peer.link.synchronize();
    await link.connect();
    expect(link.status()).toMatchObject({ downloaded: true, needsAttention: false, pending: false });
    await cluster.settle();
    expect(replica.store.get("base")?.val.title).toBe("remote");
    expect(peer.replica.store.get("pending")?.val.title).toBe("only here");
    await cluster.restart(0);
    expect(owner.replica.meta().legacy).toBeNull();
    expect(await owner.replica.outcome(change.id)).toMatchObject({ dropped: [{ id: "base", path: "/title" }] });
    expect(await cluster.relayHistory()).toEqual({ states: 1, updates: 2 });
  } finally {
    await cluster.close();
  }
}, 60_000);

test("returning peers keep founding bases after a compacted edit and revert", async () => {
  const { cluster, replica, link, owner } = await setup();
  try {
    const change = replica.save([
      { id: "base", kind: "test/ticket", set: { "/title": "local", "/details": "keep me" } },
    ]);
    const peer = await cluster.add(false);
    peer.replica.orderer = new LocalOrderer();
    peer.replica.online = true;
    peer.replica.saveValue("base", "test/ticket", { title: "converted" });
    peer.replica.online = false;
    peer.replica.orderer = peer.link;
    await peer.link.connect();
    for (const title of ["edited", "converted"]) {
      peer.replica.saveValue("base", "test/ticket", { title });
      await peer.link.synchronize();
    }
    expect(await peer.link.buildLatestState()).toBe(true);
    expect(peer.replica.meta().manifestUpTo).toBe(2);
    await link.connect();
    expect(link.status()).toMatchObject({ downloaded: true, needsAttention: false, pending: false });
    await cluster.settle();
    expect(peer.replica.store.get("base")?.val).toEqual({ title: "converted", details: "keep me" });
    expect(peer.replica.store.get("pending")?.val.title).toBe("only here");
    await cluster.restart(0);
    expect(owner.replica.meta().legacy).toBeNull();
    expect(await owner.replica.outcome(change.id)).toMatchObject({ dropped: [{ id: "base", path: "/title" }] });
  } finally {
    await cluster.close();
  }
}, 60000);

test("returning preferences recover peer conflicts and create only missing items after reading the tail", async () => {
  const { cluster, replica, link, converted, owner } = await setup();
  try {
    const peer = await cluster.add(false);
    const kind = "core/preference";
    for (const r of [replica, peer.replica]) r.store.registerKinds({ [kind]: {} });
    peer.replica.orderer = new LocalOrderer();
    peer.replica.online = true;
    peer.replica.saveValue("base", "test/ticket", { title: "converted" });
    peer.replica.saveValue("different", kind, { value: "peer" });
    peer.replica.online = false;
    peer.replica.orderer = peer.link;
    await peer.link.connect();
    peer.replica.saveValue("raced", kind, { other: "remote" });
    await peer.link.synchronize();
    replica.store.commit({
      puts: ["different", "raced", "added"].map((id) => ({
        id,
        kind,
        val: { value: id },
        canon: null,
        stamps: { "/value": [0, "legacy"] },
        rev: 0,
        deleted: false,
        vdeleted: false,
      })),
      meta: { legacy: { ...converted, localOnlyKinds: [kind] } },
    });
    await replica.store.durable();
    await link.connect();
    await cluster.settle();
    await cluster.restart(0);
    const third = await cluster.add();
    for (const device of [owner, peer, third]) {
      expect(device.replica.store.get("raced")?.val).toEqual({ other: "remote" });
      expect(device.replica.store.get("different")?.val).toEqual({ value: "peer" });
      expect(device.replica.store.get("added")?.val).toEqual({ value: "added" });
      expect(device.replica.store.get("pending")?.val.title).toBe("only here");
    }
    expect(owner.replica.store.recoveryIds()).toEqual(["different", "raced"]);
    expect(owner.replica.store.recoveredItem("different")?.val.value).toBe("different");
    expect(owner.replica.store.recoveredItem("raced")?.val.value).toBe("raced");
    expect(peer.replica.store.recoveryIds()).toEqual([]);
    expect(third.replica.store.recoveryIds()).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60000);

test("returning imported edits recover both legacy and tail conflicts while sharing the safe path", async () => {
  const { cluster, replica, link, owner } = await setup();
  try {
    const peer = await cluster.add(false);
    const kind = "test/ticket";
    peer.replica.orderer = new LocalOrderer();
    peer.replica.online = true;
    peer.replica.saveValue("base", kind, { title: "changed before upgrade", status: "old" });
    peer.replica.online = false;
    peer.replica.orderer = peer.link;
    await peer.link.connect();
    peer.replica.save([{ id: "base", kind, set: { "/status": "changed since upgrade" } }]);
    await peer.link.synchronize();
    replica.store.commit({
      puts: [
        {
          id: "base",
          kind,
          val: { title: "old", status: "old" },
          canon: null,
          rev: 0,
          deleted: false,
          vdeleted: false,
          stamps: { "/title": [0, "legacy"], "/status": [0, "legacy"] },
        },
      ],
    });
    const save = replica.save([
      { id: "base", kind, set: { "/title": "my title", "/status": "my status", "/position": 3 } },
    ]);
    await replica.store.durable();
    await link.connect();
    await cluster.settle();
    await cluster.restart(0);
    const third = await cluster.add();
    for (const device of [owner, peer, third]) {
      expect(device.replica.store.get("base")?.val).toEqual({
        title: "changed before upgrade",
        status: "changed since upgrade",
        position: 3,
      });
    }
    expect(await owner.replica.outcome(save.id)).toMatchObject({
      status: "synced",
      dropped: [
        { id: "base", path: "/title" },
        { id: "base", path: "/status" },
      ],
    });
    expect(owner.replica.store.outcome(save.id)?.detail).toMatchObject({ save });
    expect(peer.replica.store.outcome(save.id)).toBeUndefined();
    expect(third.replica.store.outcome(save.id)).toBeUndefined();
  } finally {
    await cluster.close();
  }
}, 60000);

test("only an explicit decision for the current incomplete space can found from this device", async () => {
  const { cluster, replica, link, converted } = await setup();
  try {
    replica.store.commit({ meta: { legacy: { ...converted, owners: [{ ...converted.owners[0]!, after: 0 }] } } });
    await link.connect();
    const first = link.status().continuationId!;
    expect(first).toBeString();
    await expect(link.continueFromThisDevice("wrong")).rejects.toThrow("expired");
    await link.synchronize();
    expect(await cluster.relayHistory()).toEqual({ states: 0, updates: 0 });
    await link.disconnect();
    await link.connect();
    const current = link.status().continuationId!;
    expect(current).not.toBe(first);
    await expect(link.continueFromThisDevice(first)).rejects.toThrow("expired");
    const approved = link.continueFromThisDevice(current);
    await expect(link.continueFromThisDevice(current)).rejects.toThrow("expired");
    await approved;
    expect(link.status()).toMatchObject({ downloaded: true, needsAttention: false, pending: false });
    expect(link.status().continuationId).toBeUndefined();
    const peer = await cluster.add();
    expect(peer.replica.store.get("base")?.val.title).toBe("converted");
    expect(peer.replica.store.get("pending")?.val.title).toBe("only here");
    expect(await cluster.relayHistory()).toEqual({ states: 1, updates: 1 });
  } finally {
    await cluster.close();
  }
}, 60000);

test("a stale continuation cannot publish after the local cursor changes", async () => {
  const { cluster, replica, link, converted } = await setup();
  try {
    replica.store.commit({ meta: { legacy: { ...converted, owners: [] } } });
    await link.connect();
    const choice = link.status().continuationId!;
    expect(choice).toBeString();
    replica.store.commit({ meta: { legacy: { ...converted, owners: [{ ...converted.owners[0]!, skipped: true }] } } });
    await expect(link.continueFromThisDevice(choice)).rejects.toThrow("expired");
    expect(link.status().continuationId).toBeString();
    expect(link.status().continuationId).not.toBe(choice);
    expect(replica.pendingCount()).toBe(1);
    expect(await cluster.relayHistory()).toEqual({ states: 0, updates: 0 });
  } finally {
    await cluster.close();
  }
}, 60000);

test("a missing or invalid space identity never offers a continuation", async () => {
  const { cluster, replica, link, converted } = await setup();
  try {
    for (const legacy of [
      { ...converted, spaceOwner: "foreign" },
      { ...converted, projectId: "foreign" },
      { ...converted, owners: [...converted.owners, ...converted.owners] },
      { ...converted, owners: [{ ...converted.owners[0]!, after: 2 }] },
    ]) {
      replica.store.commit({ meta: { legacy } });
      await link.connect();
      expect(link.status().needsAttention).toBe(true);
      expect(link.status().continuationId).toBeUndefined();
      await link.disconnect();
    }
    expect(await cluster.relayHistory()).toEqual({ states: 0, updates: 0 });
  } finally {
    await cluster.close();
  }
}, 60000);

test("the founder resumes after a crash between adoption and cleanup even if a peer compacted", async () => {
  const { cluster, replica, converted, owner } = await setup();
  try {
    const { space, server, context } = cluster;
    const documentId = await space.documentId("records-v2");
    const input = { origin: server.url.origin, space, documentId, signal: new AbortController().signal };
    const token = async () => context.token;
    const relay = createDocumentRelay({ ...input, token, protocolVersion: 2, documentFormat: 2 });
    expect(await prepareConvertedSpace({ ...input, replica, relay }, token)).toBe(true);
    // Recreate the durable boundary after adoption but before clearing the conversion marker.
    const foundingStateId = replica.meta().manifest;
    replica.store.commit({ meta: { joined: false, legacy: { ...converted, foundingStateId } } });
    await replica.store.durable();
    const peer = await cluster.add();
    peer.replica.saveValue("base", "test/ticket", { title: "remote" });
    await peer.link.synchronize();
    expect(await peer.link.buildLatestState()).toBe(true);
    expect(peer.replica.meta().manifest).not.toBe(foundingStateId);
    await cluster.restart(0);
    expect(owner.replica.meta().legacy).toBeNull();
    await cluster.settle();
    expect(owner.replica.store.get("base")?.val.title).toBe("remote");
    expect(peer.replica.store.get("pending")?.val.title).toBe("only here");
    expect(owner.replica.pendingCount()).toBe(0);
  } finally {
    await cluster.close();
  }
}, 60_000);
