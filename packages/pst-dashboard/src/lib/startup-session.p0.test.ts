import { expect, test } from "bun:test";
import { type DashboardSession, startBrowserSession, startDashboardPage } from "./startup-session";
import { connectDashboardSync } from "./sync/dashboard-sync";

test("session creation authenticates a cold launch without a second round trip", async () => {
  const calls: string[] = [];
  const signedIn = await startBrowserSession("one-use", {
    claim: async (code) => {
      calls.push(code);
      return "new-session";
    },
    store: (secret) => calls.push(secret),
    checkExisting: async () => {
      throw new Error("unexpected readiness probe");
    },
  });
  expect(signedIn).toBe(true);
  expect(calls).toEqual(["one-use", "new-session"]);
});

test("absence, rejection or failed persistence of a login code still requires checking the current session", async () => {
  for (const code of [null, "expired", "storage-blocked"]) {
    let checked = false;
    const signedIn = await startBrowserSession(code, {
      claim: async (value) => {
        if (value === "expired") throw new Error();
        return "secret";
      },
      store: () => {
        throw new Error("storage blocked");
      },
      checkExisting: async () => {
        checked = true;
        return false;
      },
    });
    expect(signedIn).toBe(false);
    expect(checked).toBe(true);
  }
});

test("closing the page cancels native login and does not store a late credential", async () => {
  const life = new AbortController();
  const claim = Promise.withResolvers<string>();
  const calls: string[] = [];
  const login = startBrowserSession(
    "one-use",
    {
      claim: () => claim.promise,
      store: (secret) => calls.push(secret),
      checkExisting: async () => {
        calls.push("checked");
        return true;
      },
    },
    life.signal,
  );
  life.abort();
  claim.resolve("late");
  await expect(login).rejects.toBe(life.signal.reason);
  expect(calls).toEqual([]);
});

const setup = () => {
  const auth = Promise.withResolvers<boolean>();
  const view = Promise.withResolvers<{
    renderDashboard(session: DashboardSession | undefined, signal: AbortSignal): Promise<void>;
  }>();
  const state = Promise.withResolvers<{ values: Record<string, string> }>();
  const ipc = Promise.withResolvers<void>();
  const calls: string[] = [];
  const page = Object.assign(new EventTarget(), {
    promptStudioDesktop: {
      getWorkbenchState: () => {
        calls.push("state");
        ipc.resolve();
        return state.promise;
      },
      setWorkbenchItem: async () => {},
      getProjectTabs: async () => {
        calls.push("tabs");
        return { projectIds: ["a"] };
      },
      getAppInfo: async () => ({ platform: "linux" }),
      setProjectTabs: async () => {},
      onWorkbenchItemChanged: () => () => {
        calls.push("unsubscribe");
      },
    },
  });
  const start = () =>
    startDashboardPage(
      page,
      () => auth.promise,
      () => view.promise,
      () => {
        calls.push("connect");
        return connectDashboardSync({ baseUrl: "http://dashboard-startup", token: "" }, () => ({
          connected: true,
          close: () => {
            calls.push("dispose");
          },
        }));
      },
    );
  const hide = (persisted = false) => page.dispatchEvent(Object.assign(new Event("pagehide"), { persisted }));
  const renderDashboard = async (session: DashboardSession | undefined, signal: AbortSignal) => {
    if (!session) {
      calls.push("signin");
      return;
    }
    expect(session.projectTabs?.projectIds).toEqual(["a"]);
    expect(session.sharedStorage?.getItem("a")).toBe("b");
    expect(session.sync.collections.isDisposed()).toBe(false);
    calls.push("render");
    signal.addEventListener(
      "abort",
      () => {
        calls.push("unmount");
      },
      { once: true },
    );
  };
  return { start, calls, auth, view, state, hide, ipc, renderDashboard };
};

test("authorized setup overlaps module loading and owns one stream through persisted pagehide", async () => {
  const x = setup();
  const ready = x.start();
  expect(x.calls).toEqual([]);
  x.auth.resolve(true);
  await x.ipc.promise;
  expect(x.calls).toEqual(["connect", "tabs", "state"]);
  x.hide(true);
  x.state.resolve({ values: { a: "b" } });
  x.view.resolve({ renderDashboard: x.renderDashboard });
  await ready;
  expect(x.calls).toEqual(["connect", "tabs", "state", "render"]);
  x.hide(true);
  x.hide();
  x.hide();
  expect(x.calls).toEqual(["connect", "tabs", "state", "render", "unsubscribe", "unmount", "dispose"]);
});

test("signed-out pages do not start sync or desktop reads", async () => {
  const x = setup();
  const ready = x.start();
  x.auth.resolve(false);
  x.view.resolve({ renderDashboard: x.renderDashboard });
  await ready;
  expect(x.calls).toEqual(["signin"]);
  x.hide();
});

test("page closure while authentication is pending blocks late work", async () => {
  const x = setup();
  const ready = x.start();
  x.hide();
  x.auth.resolve(true);
  x.view.resolve({ renderDashboard: x.renderDashboard });
  await ready;
  expect(x.calls).toEqual([]);
});

test("page closure during IPC immediately releases sync and storage, even if the late read fails", async () => {
  const x = setup();
  const ready = x.start();
  x.auth.resolve(true);
  await x.ipc.promise;
  x.hide();
  expect(x.calls).toEqual(["connect", "tabs", "state", "unsubscribe", "dispose"]);
  x.state.reject(new Error("late rejection"));
  x.view.resolve({ renderDashboard: x.renderDashboard });
  await ready;
  expect(x.calls).toEqual(["connect", "tabs", "state", "unsubscribe", "dispose"]);
});

test("page closure before main is ready cannot reacquire sync or mount a late workbench", async () => {
  const x = setup();
  const ready = x.start();
  x.auth.resolve(true);
  await x.ipc.promise;
  x.state.resolve({ values: { a: "b" } });
  await Promise.resolve();
  x.hide();
  x.view.resolve({ renderDashboard: x.renderDashboard });
  await ready;
  expect(x.calls).toEqual(["connect", "tabs", "state", "unsubscribe", "dispose"]);
});

test("a failed import closes active startup resources and reports the original error", async () => {
  const x = setup();
  const ready = x.start();
  x.auth.resolve(true);
  await x.ipc.promise;
  const error = new Error("failed import");
  x.view.reject(error);
  await expect(ready).rejects.toBe(error);
  expect(x.calls).toEqual(["connect", "tabs", "state", "unsubscribe", "dispose"]);
  x.state.resolve({ values: { a: "b" } });
  x.hide();
});

test("startup reads failing during main import close the existing stream", async () => {
  const x = setup();
  const ready = x.start();
  x.auth.resolve(true);
  await x.ipc.promise;
  const error = new Error("failed storage");
  x.state.reject(error);
  await expect(ready).rejects.toBe(error);
  x.view.resolve({ renderDashboard: x.renderDashboard });
  expect(x.calls).toEqual(["connect", "tabs", "state", "unsubscribe", "dispose"]);
});
