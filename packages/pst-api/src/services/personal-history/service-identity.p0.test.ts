import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryDocumentStore } from "pstdio-sync";
import { EventBus } from "../../features/sync/event-bus";
import { createPersonalIdentity } from "./identity";
import { memoryPersonalIndexFixture } from "./index.fixture";
import { createSessionLogFiles } from "./log-files";
import { createPersonalHistoryService } from "./service";

test("an index read held across an account switch cannot return or republish the earlier account's records", async () => {
  const store = createMemoryDocumentStore();
  const started = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const root = await mkdtemp(join(tmpdir(), "history-identity-"));
  const logs = createSessionLogFiles(root);
  const indexDevices = logs.indexDevices;
  logs.indexDevices = async (namespace) => {
    started.resolve();
    await released.promise;
    return indexDevices(namespace);
  };
  let accountId = "alice";
  const events = new EventBus();
  const index = memoryPersonalIndexFixture();
  const nativeAccount = {
    status: async () => ({
      login: {
        accountId,
        deviceId: "reader",
        managerOrigin: "https://manager.example",
        relayOrigin: "https://relay.example",
      },
      cloudProjects: [],
      cloudProjectsLoaded: true,
      features: { relay: true },
    }),
  };
  const identity = createPersonalIdentity({ account: nativeAccount, eventBus: events, changed: () => {} });
  const service = createPersonalHistoryService({
    identity,
    documents: { open: () => store },
    projects: { list: async () => [] },
    logs,
    index: index.index,
    logStreams: index.logs,
  });
  const delivered: unknown[] = [];
  const stop = service.watchMessages("private-session", (message) => delivered.push(message));
  const pending = service.sessions("project");
  await started.promise;
  accountId = "bob";
  await service.refreshIdentity();
  released.resolve();
  expect(await pending).toEqual([]);
  expect(events.getSince(0)).toEqual([]);
  service.messageReceived("private-session", {
    index: 0,
    live: true,
    message: {
      id: "private",
      role: "assistant",
      parts: [{ type: "text", text: "Alice private message" }],
    },
  });
  expect(delivered).toEqual([]);
  stop();
  await service.close();
  await identity.close();
  await rm(root, { recursive: true, force: true });
});

const sharedHistoryFixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "shared-history-identity-"));
  const native = new Set<() => void>();
  let watches = 0;
  let accountId = "alice";
  const eventBus = new EventBus();
  const account: Parameters<typeof createPersonalIdentity>[0]["account"] = {
    status: async () => ({
      login: {
        accountId,
        deviceId: "reader",
        managerOrigin: "https://manager.example",
        relayOrigin: "https://relay.example",
      },
      cloudProjects: [],
      cloudProjectsLoaded: true,
      features: { relay: true },
    }),
    watch(listener) {
      watches++;
      native.add(listener);
      return () => {
        native.delete(listener);
      };
    },
  };
  const identity = createPersonalIdentity({ account, eventBus, changed: () => {} });
  await identity.refresh();
  const index = memoryPersonalIndexFixture();
  const input = {
    identity,
    documents: { open: () => createMemoryDocumentStore() },
    projects: { list: async () => [] },
    logs: createSessionLogFiles(root),
    index: index.index,
    logStreams: index.logs,
  };
  const service = createPersonalHistoryService(input);
  await service.refreshIdentity();
  return {
    identity,
    service,
    get watches() {
      return watches;
    },
    async refresh(next = accountId) {
      accountId = next;
      for (const listener of [...native]) listener();
      await identity.read();
      await service.refreshIdentity();
    },
    async close() {
      if ("close" in service && typeof service.close === "function") await service.close();
      await identity.close();
      native.clear();
      await rm(root, { recursive: true, force: true });
    },
  };
};

test("history shares the injected identity without adding a native account watch", async () => {
  const state = await sharedHistoryFixture();
  try {
    expect(state.watches).toBe(1);
  } finally {
    await state.close();
  }
});

test("same-principal status refresh keeps history readers while every identity revision still invalidates", async () => {
  const state = await sharedHistoryFixture();
  const seen: unknown[] = [];
  let revisions = 0;
  const stopIdentity = state.identity.watch(() => {
    revisions++;
  });
  const stop = state.service.watchMessages("session", (value) => seen.push(value), "project");
  try {
    const revision = state.identity.revision;
    await state.refresh();
    expect(state.identity.revision).not.toBe(revision);
    expect(revisions).toBeGreaterThan(0);
    expect(state.service.readingSessions("project")).toEqual(["session"]);
    state.service.messageReceived("session", {
      index: 0,
      live: true,
      message: { id: "message", role: "assistant", parts: [{ type: "text", text: "ordinary live message" }] },
    });
    expect(seen).toHaveLength(1);
    await state.refresh("bob");
    expect(state.service.readingSessions("project")).toEqual([]);
    state.service.messageReceived("session", {
      index: 1,
      live: true,
      message: { id: "old", role: "assistant", parts: [] },
    });
    expect(seen).toHaveLength(1);
  } finally {
    stop();
    stopIdentity();
    await state.close();
  }
});

test("history retirement clears its listeners and keeps the shared identity owned by the app", async () => {
  const state = await sharedHistoryFixture();
  let delivered = 0;
  const stop = state.service.watchMessages(
    "session",
    () => {
      delivered++;
    },
    "project",
  );
  try {
    expect("close" in state.service).toBe(true);
    if ("close" in state.service && typeof state.service.close === "function") {
      await state.service.close();
      await state.service.close();
    }
    expect(state.identity.signal.aborted).toBe(false);
    expect(state.service.readingSessions("project")).toEqual([]);
    state.service.messageReceived("session", {
      index: 0,
      live: true,
      message: { id: "closed", role: "assistant", parts: [] },
    });
    expect(delivered).toBe(0);
    await state.refresh("bob");
    expect(delivered).toBe(0);
  } finally {
    stop();
    await state.close();
  }
});
