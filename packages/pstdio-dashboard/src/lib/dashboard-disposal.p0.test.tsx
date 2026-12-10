import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "@/workbench/public/index";
import { apiClientOptions } from "./api";
import { storeBrowserSession } from "./browser-session";
import { createDashboardDisposal } from "./dashboard-disposal";
import { retainRuntimeConnection } from "./runtime-connection";
import { getRuntimeCollections, releaseRuntimeCollections, retainRuntimeCollections } from "./sync/collections";
import { SyncProvider } from "./sync/sync-provider";

test("React unmount does not retire the dashboard connection before accepted preference writes finish", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "__PSTDIO_CONFIG__");
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  const server = Bun.serve({ port: 0, fetch: () => new Response(null, { status: 503 }) });
  Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", {
    configurable: true,
    value: { apiBaseUrl: server.url.origin },
  });
  storeBrowserSession("previous");
  const connection = apiClientOptions();
  const releaseConnection = retainRuntimeConnection(connection);
  const owner = getRuntimeCollections(connection);
  const workbench = createWorkbench();
  const held = Promise.withResolvers<void>();
  workbench.preferences.registerSchema({ properties: { retained: { type: "boolean", scope: "user" } } });
  workbench.preferences.registerValueAdapter("retained", { get: () => false, set: () => held.promise });
  const write = workbench.preferences.setValue("retained", true, { scope: "user" });
  let renderer: ReactTestRenderer | undefined;
  let closing: Promise<void> | undefined;
  try {
    // Another window claims a fresh session while this document awaits native/cache setup.
    storeBrowserSession("replacement");
    await act(async () => {
      renderer = create(
        <SyncProvider>
          <span />
        </SyncProvider>,
      );
    });
    expect(getRuntimeCollections()).toBe(owner);
    const lifetime = createDashboardDisposal({
      connection,
      detach: () => renderer!.unmount(),
      disposeWorkbench: async () => {
        await workbench.dispose();
        releaseConnection();
      },
    });
    await act(async () => {
      closing = lifetime.dispose();
    });
    expect(lifetime.isRetiring()).toBe(true);
    expect(owner.isDisposed()).toBe(false);
    expect(owner.getWriter("settings")).toBeDefined();
    held.resolve();
    await write;
    await closing;
    expect(owner.isDisposed()).toBe(true);
    expect(apiClientOptions().token).toBe("replacement");
  } finally {
    held.resolve();
    await write;
    await closing;
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    await owner.dispose();
    await server.stop(true);
    releaseConnection();
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (previous) Object.defineProperty(globalThis, "__PSTDIO_CONFIG__", previous);
    else Reflect.deleteProperty(globalThis, "__PSTDIO_CONFIG__");
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});

test("failed cleanup keeps its dashboard hold until explicit retry and respects another owner", async () => {
  const connection = { baseUrl: "http://cleanup-holds.invalid", token: "owner" };
  const owner = retainRuntimeCollections(connection); // Independent consumer.
  const provider = retainRuntimeCollections(connection);
  const failure = Object.assign(new Error("Text cleanup interrupted"), { retryable: true });
  let attempts = 0;
  const lifetime = createDashboardDisposal({
    connection,
    detach: () => {
      void releaseRuntimeCollections(connection);
    },
    disposeWorkbench: async () => {
      if (++attempts === 1) throw failure;
    },
  });
  try {
    await expect(lifetime.dispose()).rejects.toBe(failure);
    expect(owner.isDisposed()).toBe(false);
    await lifetime.dispose();
    await lifetime.dispose();
    expect(attempts).toBe(2);
    expect(provider).toBe(owner);
    expect(owner.isDisposed()).toBe(false);
  } finally {
    await releaseRuntimeCollections(connection);
    await owner.dispose();
  }
});

test("a failed runtime retirement does not release a replacement owner's hold on retry", async () => {
  const connection = { baseUrl: "http://failed-retirement.invalid", token: "owner" };
  const owner = getRuntimeCollections(connection);
  const failure = Object.assign(new Error("Runtime cleanup failed"), { retryable: true });
  const stop = owner.onDispose(() => {
    throw failure;
  });
  const lifetime = createDashboardDisposal({ connection, detach: () => {}, disposeWorkbench: async () => {} });
  await expect(lifetime.dispose()).rejects.toBe(failure);
  stop();
  const replacement = retainRuntimeCollections(connection);
  try {
    await expect(lifetime.dispose()).rejects.toBe(failure);
    expect(replacement.isDisposed()).toBe(false);
  } finally {
    await releaseRuntimeCollections(connection);
    await owner.dispose();
  }
});

test("retiring an earlier dashboard cannot restore its connection after a newer owner closes", () => {
  const initial = apiClientOptions();
  const first = retainRuntimeConnection({ baseUrl: "http://first-owner.invalid", token: "first" });
  const second = retainRuntimeConnection({ baseUrl: "http://second-owner.invalid", token: "second" });
  try {
    first();
    expect(apiClientOptions().token).toBe("second");
    second();
    expect(apiClientOptions()).toEqual(initial);
  } finally {
    first();
    second();
  }
});
