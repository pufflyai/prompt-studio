import { afterAll, beforeAll, expect, test } from "bun:test";
import { LocalOrderer } from "pstdio-records";
import { defaultRelayLimits } from "pstdio-relay";
import { createLiveConnection } from "pstdio-sync/relay";
import { openCluster, recordsFixture } from "./relay.fixture";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("a fresh device loads a founded state at sequence zero before its first connect completes", async () => {
  const cluster = await openCluster(fixture, 0);
  try {
    const source = await cluster.add(false);
    source.replica.orderer = new LocalOrderer();
    source.replica.online = true;
    source.replica.saveValue("local", "test/ticket", { title: "founded offline" });
    await source.replica.store.durable();
    source.replica.orderer = source.link;
    await source.link.connect();
    expect(source.replica.meta().epoch).toBe(1);
    expect(source.replica.meta().appliedSeq).toBe(0);
    const joined = await cluster.add();
    expect(joined.replica.store.get("local")?.val.title).toBe("founded offline");
    expect(joined.replica.meta().epoch).toBe(1);
    expect(joined.replica.meta().manifest).not.toBeNull();
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);

test("a fresh device drains a paged tail without importing server records as local saves", async () => {
  const paged = {
    ...fixture,
    context: (options: Parameters<typeof fixture.context>[0]) =>
      fixture.context({ ...options, limits: { ...defaultRelayLimits, maxReadBytes: 1 } }),
  };
  const cluster = await openCluster(paged, 1);
  try {
    const source = cluster.devices[0]!;
    for (let index = 0; index < 3; index++) {
      source.replica.saveValue(`item-${index}`, "test/ticket", { title: `remote-${index}` });
      await source.link.synchronize();
    }
    const sequence = source.replica.meta().appliedSeq;
    expect(sequence).toBe(3);
    expect(source.replica.meta().manifest).toBeNull();
    const joined = await cluster.add();
    expect(joined.replica.meta().counter).toBe(0);
    expect(joined.replica.meta().appliedSeq).toBe(sequence);
    for (let index = 0; index < 3; index++)
      expect(joined.replica.store.get(`item-${index}`)?.val.title).toBe(`remote-${index}`);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);

test("interrupted initial state adoption preserves conditional drafts on reconnect", async () => {
  const cluster = await openCluster(fixture, 0);
  const blocked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path.includes("/states/")) {
        blocked.resolve();
        await release.promise;
        return new Response(null, { status: 503 });
      }
      return fetch(new URL(path, cluster.server.url), request);
    },
  });
  let live: ReturnType<typeof createLiveConnection> | undefined;
  const controller = new AbortController();
  try {
    const source = await cluster.add(false);
    source.replica.orderer = new LocalOrderer();
    source.replica.online = true;
    source.replica.saveValue("ticket", "test/ticket", { title: "base" });
    source.replica.orderer = source.link;
    await source.link.connect();
    source.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "current" } }]);
    await source.link.synchronize();
    expect(await source.link.buildLatestState()).toBe(true);
    const joining = await cluster.add(false);
    const draft = joining.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "draft" } }], {
      conditional: true,
    });
    live = createLiveConnection({
      origin: cluster.server.url.origin,
      projectId: cluster.context.scope.workbenchId,
      access: joining.link.options.access,
      signal: controller.signal,
    });
    joining.link.options.live = live;
    joining.link.options.origin = proxy.url.origin;
    const connected = joining.link.connect();
    void connected.catch(() => {});
    await blocked.promise;
    await joining.link.disconnect();
    await connected;
    expect(joining.replica.meta().epoch).toBe(0);
    expect(joining.replica.meta().appliedSeq).toBe(0);
    live.close();
    joining.link.options.live = undefined;
    joining.link.options.origin = cluster.server.url.origin;
    await joining.link.connect();
    await cluster.settle();
    expect(await joining.replica.outcome(draft.id)).toMatchObject({ status: "refused" });
    expect(source.replica.store.get("ticket")?.val.title).toBe("current");
    expect(joining.replica.store.outcome(draft.id)?.detail).toHaveProperty("save");
    expect(cluster.errors).toEqual([]);
  } finally {
    release.resolve();
    controller.abort();
    live?.close();
    await proxy.stop(true);
    await cluster.close();
  }
}, 60_000);
