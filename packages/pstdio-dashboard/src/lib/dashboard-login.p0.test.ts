import { expect, it } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { getRuntimePaintCache } from "@/shared/extensions/first-paint/runtime-paint-cache";
import { connectDashboardLogin } from "./dashboard-login";
import { createRuntimeCollections } from "./sync/collections";

it("keeps the prepared document while replacing a cached desktop connection with its first login", async () => {
  const target = Object.assign(new EventTarget(), { location: { hash: "" } });
  const events: string[] = [];
  const mounted = Promise.withResolvers<void>();
  const connected = connectDashboardLogin({
    target,
    preparingDesktop: true,
    hasSession: true,
    claim: async ({ code }) => {
      if (code) events.push(`claim:${code}`);
    },
    mount: async (awaitingLogin) => {
      events.push(awaitingLogin ? "cached" : "authenticated");
      mounted.resolve();
      return async () => {
        events.push("dispose");
      };
    },
    recover: async (error) => {
      throw error;
    },
    reload: () => {
      events.push("reload");
    },
  });
  await mounted.promise;
  expect(events).toEqual(["cached"]);
  target.location.hash = "#browser-login=first";
  target.dispatchEvent(new Event("hashchange"));
  const dispose = await connected;
  expect(events).toEqual(["cached", "dispose", "claim:first", "authenticated"]);
  target.location.hash = "#browser-login=later";
  target.dispatchEvent(new Event("hashchange"));
  expect(events.at(-1)).toBe("reload");
  await dispose();
});

it("waits for authentication before creating a first-launch workbench", async () => {
  const target = Object.assign(new EventTarget(), { location: { hash: "" } });
  const events: string[] = [];
  const connected = connectDashboardLogin({
    target,
    preparingDesktop: true,
    hasSession: false,
    claim: async ({ code }) => {
      if (code) events.push(`claim:${code}`);
    },
    mount: async () => {
      events.push("mount");
      return async () => {};
    },
    recover: async (error) => {
      throw error;
    },
    reload: () => {
      events.push("reload");
    },
  });
  await Promise.resolve();
  expect(events).toEqual([]);
  target.location.hash = "#browser-login=initial";
  target.dispatchEvent(new Event("hashchange"));
  await connected;
  expect(events).toEqual(["claim:initial", "mount"]);
});

it("keeps display hints across the handoff while fencing the previous connection's live data and late writes", async () => {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousDatabase = globalThis.indexedDB;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
  globalThis.indexedDB = new IDBFactory();
  const owners: ReturnType<typeof createRuntimeCollections>[] = [];
  const target = Object.assign(new EventTarget(), { location: { hash: "" } });
  const mounted = Promise.withResolvers<void>();
  let token = "previous-runtime";
  let lateWrite: ((value: unknown) => void) | undefined;
  try {
    const connected = connectDashboardLogin({
      target,
      preparingDesktop: true,
      hasSession: true,
      claim: async () => {
        expect(owners[0]!.isDisposed()).toBe(true);
        token = "replacement-runtime";
        lateWrite!("late old result");
      },
      mount: async (awaitingLogin) => {
        const owner = createRuntimeCollections({ baseUrl: "http://initial-native-link.invalid", token });
        owners.push(owner);
        const cache = getRuntimePaintCache(owner);
        await cache.ready;
        if (awaitingLogin) {
          cache.put("project", "metadata", "accepted display");
          await cache.flush();
          lateWrite = cache.writer("project", "metadata");
          owner.getWriter("sessions")!.upsert({ id: "old-session" });
          mounted.resolve();
        } else {
          expect(owner.connection.token).toBe("replacement-runtime");
          expect(cache.get("project", "metadata")).toBe("accepted display");
          expect(owner.getCollection("sessions").size).toBe(0);
        }
        return () => owner.dispose();
      },
      recover: async (error) => {
        throw error;
      },
      reload: () => {
        throw new Error("Initial native login must keep the prepared document");
      },
    });
    await mounted.promise;
    target.location.hash = "#browser-login=replacement";
    target.dispatchEvent(new Event("hashchange"));
    const dispose = await connected;
    const current = getRuntimePaintCache(owners[1]!);
    current.put("project", "metadata", "fresh display");
    await current.flush();
    lateWrite!("another late result");
    expect(current.get("project", "metadata")).toBe("fresh display");
    await dispose();
  } finally {
    await Promise.all(owners.map((owner) => owner.dispose()));
    globalThis.indexedDB = previousDatabase;
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

it("retains failed cleanup for explicit retry before claiming the initial replacement credential", async () => {
  const target = Object.assign(new EventTarget(), { location: { hash: "" } });
  const mounted = Promise.withResolvers<void>();
  const recovery = Promise.withResolvers<() => Promise<void>>();
  const recovered = Promise.withResolvers<void>();
  let attempts = 0;
  let claimed = false;
  const connected = connectDashboardLogin({
    target,
    preparingDesktop: true,
    hasSession: true,
    claim: async () => {
      claimed = true;
    },
    mount: async (awaitingLogin) => {
      mounted.resolve();
      return async () => {
        if (awaitingLogin && ++attempts === 1)
          throw Object.assign(new Error("Text disconnect interrupted"), { retryable: true });
      };
    },
    recover: async (_error: unknown, retry: () => Promise<void>) => {
      recovery.resolve(retry);
      await recovered.promise;
    },
    reload: () => {
      throw new Error("Cleanup recovery must retain this document");
    },
  });
  const outcome = connected.then(
    () => "connected",
    () => "rejected",
  );
  await mounted.promise;
  target.location.hash = "#browser-login=replacement";
  target.dispatchEvent(new Event("hashchange"));
  expect(await Promise.race([recovery.promise.then(() => "retry available"), outcome])).toBe("retry available");
  expect(claimed).toBe(false);
  expect(attempts).toBe(1);
  await (await recovery.promise)();
  recovered.resolve();
  const dispose = await connected;
  expect(claimed).toBe(true);
  expect(attempts).toBe(2);
  await dispose();
});
