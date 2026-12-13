import { expect, test } from "bun:test";
import { EventBus } from "../../features/sync/event-bus";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createPersonalIdentity } from "./identity";

test("identity observers read the refreshed account rather than the previous cached login", async () => {
  let signedIn = false;
  let changed = () => {};
  const identity = createPersonalIdentity({
    account: {
      watch: (listener) => {
        changed = listener;
        return () => {};
      },
      status: async () => ({
        login: signedIn
          ? {
              accountId: "alice",
              deviceId: "device",
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
            }
          : null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
        features: null,
      }),
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  let observed: ReturnType<typeof identity.read> | undefined;
  let stop = () => {};
  try {
    await identity.read();
    stop = identity.watch(() => {
      observed ??= identity.read();
    });
    signedIn = true;
    changed();
    expect((await observed)?.accountId).toBe("alice");
  } finally {
    stop();
    await identity.close();
  }
});

test("a stale account read cannot overwrite or return an identity after its change notification", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let accountId = "alice";
  let first = true;
  let changed = () => {};
  const identity = createPersonalIdentity({
    account: {
      watch: (listener) => {
        changed = listener;
        return () => {};
      },
      status: async () => {
        const startedAccount = accountId;
        if (first) {
          first = false;
          entered.resolve();
          await release.promise;
        }
        return {
          login: {
            accountId: startedAccount,
            deviceId: "device",
            managerOrigin: "http://manager.example",
            relayOrigin: "http://relay.example",
          },
          cloudProjects: [],
          cloudProjectsLoaded: true,
          features: { relay: true },
        };
      },
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  const pending = identity.read();
  await entered.promise;
  accountId = "bob";
  changed();
  expect((await identity.read())?.accountId).toBe("bob");
  release.resolve();
  expect((await pending)?.accountId).toBe("bob");
  expect(identity.version).toContain("bob");
});

test("a transient identity read failure does not poison later reads without an account change", async () => {
  let calls = 0;
  const identity = createPersonalIdentity({
    account: {
      watch: () => () => {},
      status: async () => {
        if (++calls === 1) throw new Error("Transient login read");
        return { login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null };
      },
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  await expectRejection(identity.read()).toThrow("Transient login read");
  expect(await identity.read()).toBeNull();
  expect(calls).toBe(2);
});

test("an account notification immediately invalidates its opaque revision even when the login is unchanged", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let changed = () => {};
  let calls = 0;
  const identity = createPersonalIdentity({
    account: {
      watch: (listener) => {
        changed = listener;
        return () => {};
      },
      status: async () => {
        if (++calls === 2) {
          entered.resolve();
          await release.promise;
        }
        return { login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null };
      },
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  try {
    await identity.read();
    const revision = identity.revision;
    const signal = identity.signal;
    expect(typeof revision.id).toBe("string");
    await identity.read();
    expect(identity.revision).toBe(revision);
    changed();
    await entered.promise;
    expect(identity.revision).not.toBe(revision);
    expect(signal.aborted).toBe(true);
    const invalidated = identity.revision;
    release.resolve();
    await identity.read();
    expect(identity.revision).toBe(invalidated);
    expect(identity.signal.aborted).toBe(false);
  } finally {
    release.resolve();
    await identity.close?.();
  }
});

test("identity shutdown unsubscribes and drains every owned account read before completing", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let changed = () => {};
  let calls = 0;
  let stopped = 0;
  let published = 0;
  const identity = createPersonalIdentity({
    account: {
      watch: (listener) => {
        changed = listener;
        return () => {
          stopped++;
        };
      },
      status: async () => {
        if (++calls === 1) {
          entered.resolve();
          await release.promise;
        }
        return { login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null };
      },
    },
    eventBus: new EventBus(),
    changed: () => {
      published++;
    },
  });
  const pending = identity.read();
  void pending.catch(() => {});
  try {
    await entered.promise;
    changed();
    await identity.read();
    const accepted = published;
    const revision = identity.revision;
    let closed = false;
    const closing = identity.close().then(() => {
      closed = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(stopped).toBe(1);
    expect(closed).toBe(false);
    expect(identity.revision).not.toBe(revision);
    expect(identity.signal.aborted).toBe(true);
    changed();
    expect(calls).toBe(2);
    await expectRejection(identity.read()).toThrow("Personal identity is closed");
    release.resolve();
    await closing;
    await expectRejection(pending).toThrow("Personal identity is closed");
    expect(published).toBe(accepted);
    await identity.close();
    expect(stopped).toBe(1);
  } finally {
    release.resolve();
    await pending.catch(() => {});
    await identity.close?.();
  }
});

test("sign-out commits its identity fence before notifying fallible observers", async () => {
  let signedIn = true;
  let changes = 0;
  const eventBus = new EventBus();
  const identity = createPersonalIdentity({
    account: {
      status: async () => ({
        login: signedIn
          ? {
              accountId: "alice",
              deviceId: "device",
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
            }
          : null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
        features: null,
      }),
    },
    eventBus,
    changed: () => {
      changes++;
    },
  });
  let observedVersion: string | undefined;
  const stop = eventBus.subscribe((event) => {
    if (event.table === "sessions" && event.op === "delete") {
      observedVersion = identity.version;
      throw new Error("Observer failed");
    }
  });
  try {
    await identity.read();
    const revision = identity.revision;
    const signal = identity.signal;
    identity.remember("sessions", "session", "p");
    identity.remember("workspaces", "workspace", "p");
    signedIn = false;
    const error = await identity.refresh().then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(error).toBeDefined();
    expect(signal.aborted).toBe(true);
    expect(identity.revision).not.toBe(revision);
    expect(identity.version).toBe("null");
    expect(observedVersion).toBe("null");
    expect(changes).toBe(2);
    expect(eventBus.getSince(0).filter((event) => event.op === "delete")).toHaveLength(2);
    expect(eventBus.getSince(0).filter((event) => event.table === "resource_events")).toHaveLength(2);
    expect(await identity.read()).toBeNull();
  } finally {
    stop();
    await identity.close();
  }
});
