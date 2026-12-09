import { expect, test } from "bun:test";
import type { AccountStatus } from "@pstdio/sdk/client";
import { workbenchCommands } from "@pstdio/sdk/extensions";
import { createHostEventPublisher } from "pstdio-extensions/bridge/host";
import {
  dashboardQueryAuthority,
  getDashboardAccountStatusQuery,
  getDashboardScopedQueries,
} from "@/lib/scoped-queries";
import { createRuntimeCollections } from "@/lib/sync/collections";
import { createWorkbench, type WorkbenchCore } from "@/workbench/public/index";
import { publishExtensionEvent, subscribeToExtensionEventFeed } from "./extension-webview-broadcast";
import { createDashboardWebviewCommandQueries } from "./webview-command-queries";

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const status = (accountId: string): AccountStatus => ({
  login: {
    accountId,
    managerOrigin: "https://account.example",
    relayOrigin: "https://relay.example",
    deviceId: "device",
  },
  features: { relay: true },
  cloudProjects: ["project"],
  cloudProjectsLoaded: true,
});
const fixture = async () => {
  let account = status("first");
  let held: Promise<Response> | undefined;
  const entered = Promise.withResolvers<void>();
  let nextCall: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  const calls: { path: string; body: unknown }[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      if (!path.includes("/commands/")) return Response.json(account);
      calls.push({ path, body: await request.json() });
      entered.resolve();
      nextCall?.resolve();
      nextCall = undefined;
      if (held) return held;
      return Response.json({
        commandId: "example.tool.command.read",
        extensionId: "example.tool",
        eventIds: [],
        outcome: { ok: true, status: "success", value: { title: account.login?.accountId } },
      });
    },
  });
  const runtime = createRuntimeCollections({ baseUrl: server.url.origin, token: "" });
  await getDashboardAccountStatusQuery(runtime).read();
  const cores: WorkbenchCore[] = [];
  const publishers: ReturnType<typeof createHostEventPublisher>[] = [];
  const core = () => {
    const value = createWorkbench({ queries: getDashboardScopedQueries(runtime) });
    value.pageLocations.setProject("project");
    cores.push(value);
    return value;
  };
  const frame = (
    workbench = core(),
    options: Pick<Parameters<typeof createDashboardWebviewCommandQueries>[0], "placement" | "isBackgroundRead"> = {},
  ) => {
    const events = createHostEventPublisher();
    events.bind(() => {});
    publishers.push(events);
    const adapter = createDashboardWebviewCommandQueries({
      runtime,
      workbench,
      events,
      queryScope: {
        runtimeId: String(runtime.id),
        ...dashboardQueryAuthority(getDashboardAccountStatusQuery(runtime).getSnapshot().data),
      },
      projectId: "project",
      extensionId: "example.tool",
      extensionInstanceId: "instance",
      webviewId: "home",
      source: ["/runtime.js", "/home.js"],
      resource: { extensionId: "example.tool", type: "note", id: "document" },
      ...options,
    });
    const request = (operation: "observe" | "read" | "refresh" = "read", commandId = "example.tool.command.read") =>
      adapter.request({
        owner: adapter.seeds().owner,
        requestId: crypto.randomUUID(),
        operation,
        command: { commandId, params: { filter: "open" }, workspaceId: "workspace" },
        dependsOn: ["example.tool.event.changed"],
      });
    return { adapter, request, workbench, close: () => events.unbind() };
  };
  return {
    runtime,
    calls,
    core,
    frame,
    entered: entered.promise,
    hold: (response: Promise<Response> | undefined) => {
      held = response;
    },
    waitForNextCall() {
      nextCall = Promise.withResolvers<void>();
      return nextCall.promise;
    },
    changeAccount: async () => {
      account = status("second");
      publishExtensionEvent({ id: "account.changed" }, runtime);
      await getDashboardAccountStatusQuery(runtime).read();
    },
    async dispose() {
      for (const publisher of publishers) publisher.unbind();
      for (const workbench of cores) await workbench.dispose();
      await runtime.dispose();
      await server.stop(true);
    },
  };
};

test("recreated dashboard frames share the actual command read without catalog invalidation or a retired core", async () => {
  const f = await fixture();
  const events: string[] = [];
  const stop = subscribeToExtensionEventFeed((event) => events.push(event.id), f.runtime);
  const first = f.frame();
  try {
    expect((await first.request())?.data).toEqual({ title: "first" });
    first.close();
    await first.workbench.dispose();
    const returned = f.frame();
    expect(returned.adapter.seeds().values[0]?.snapshot.data).toEqual({ title: "first" });
    expect((await returned.request())?.data).toEqual({ title: "first" });
    expect(f.calls).toHaveLength(1);
    publishExtensionEvent({ id: "example.tool.event.changed", projectId: "other" }, f.runtime);
    publishExtensionEvent({ id: "example.tool.event.changed", projectId: "project" }, f.runtime);
    await turn();
    expect(f.calls).toHaveLength(1);
    expect((await returned.request())?.data).toEqual({ title: "first" });
    expect(f.calls).toHaveLength(2);
    expect(f.calls[0]).toMatchObject({
      path: "/v1/projects/project/extensions/commands/example.tool.command.read/execute",
      body: {
        params: { filter: "open" },
        workspaceId: "workspace",
        source: "dashboard",
        resource: { extensionId: "example.tool", type: "note", id: "document" },
        slot: { id: "home", kind: "panel" },
      },
    });
    expect(events).toEqual(["example.tool.event.changed", "example.tool.event.changed"]);
  } finally {
    stop();
    await f.dispose();
  }
});

test("dashboard built-in queries use each actual core's command and retire its private history", async () => {
  const f = await fixture();
  const a = f.core();
  const b = f.core();
  for (const [core, title] of [
    [a, "A recents"],
    [b, "B recents"],
  ] as const)
    core.commands.registerCommand(
      { id: workbenchCommands.recentResources.id, label: "Recent" },
      { execute: () => title },
    );
  const first = f.frame(a);
  const second = f.frame(b);
  try {
    expect((await first.request("read", workbenchCommands.recentResources.id))?.data).toBe("A recents");
    expect(second.adapter.seeds().values).toHaveLength(0);
    expect((await second.request("read", workbenchCommands.recentResources.id))?.data).toBe("B recents");
    await a.dispose();
    await expect(first.request("refresh", workbenchCommands.recentResources.id)).rejects.toThrow("closed");
    expect((await second.request("refresh", workbenchCommands.recentResources.id))?.data).toBe("B recents");
    expect(f.calls).toHaveLength(0);
  } finally {
    await f.dispose();
  }
});

test.each([false, true])("a query keeps its admitted read while parked (invalidated: %s)", async (invalidated) => {
  const f = await fixture();
  const held = Promise.withResolvers<Response>();
  const value = { title: "first" };
  const workbench = f.core();
  const page = (id: string) => ({ kind: "page" as const, extensionId: "example.tool", id });
  const resource = { extensionId: "example.tool", type: "note", id: "document", projectId: "project" };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: "note", title: "Note", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "home",
    ref: page("home"),
    path: "home",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "note" }, presentation: "page", cardinality: "one" },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "notes",
    ref: page("notes"),
    path: "notes",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "example.tool", id: "note" }] },
    main: { kind: "view", view: { kind: "view", id: "note" }, presentation: "tabs", cardinality: "many" },
    slots: [],
  });
  const open = (id = resource.id) =>
    workbench.pageLocations.navigate({ kind: "page", page: page("notes"), resource: { ...resource, id }, open: "pin" });
  try {
    expect(open().ok).toBe(true);
    const placement = workbench.layout.getActivePanel("main")!;
    const frame = f.frame(workbench, { placement });
    expect(workbench.pageLocations.navigate({ kind: "page", page: page("home") }).ok).toBe(true);
    expect(workbench.viewers.captureContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
    expect(workbench.viewers.isViewerPresented(placement.placementIdentity!)).toBe(false);
    f.hold(held.promise);
    const waiting = frame.request();
    void waiting.catch(() => {});
    await turn();
    expect(f.calls).toHaveLength(0);
    expect(open().ok).toBe(true);
    expect(open("another-tab").ok).toBe(true);
    expect(workbench.viewers.isViewerPresented(placement.placementIdentity!)).toBe(false);
    await turn();
    expect(f.calls).toHaveLength(0);
    expect(open().ok).toBe(true);
    await f.entered;
    expect(workbench.pageLocations.navigate({ kind: "page", page: page("home") }).ok).toBe(true);
    if (invalidated) publishExtensionEvent({ id: "example.tool.event.changed", projectId: "project" }, f.runtime);
    held.resolve(
      Response.json({
        commandId: "example.tool.command.read",
        extensionId: "example.tool",
        eventIds: [],
        outcome: { ok: true, status: "success", value },
      }),
    );
    if (invalidated) {
      await turn();
      expect(f.calls).toHaveLength(1);
      f.hold(undefined);
      expect(open().ok).toBe(true);
    }
    expect((await waiting)?.data).toEqual(value);
    const admittedCalls = invalidated ? 2 : 1;
    expect(f.calls).toHaveLength(admittedCalls);

    expect(open().ok).toBe(true);
    f.hold(undefined);
    expect((await frame.request("observe"))?.data).toEqual(value);
    expect(workbench.pageLocations.navigate({ kind: "page", page: page("home") }).ok).toBe(true);
    const refreshed = f.waitForNextCall();
    publishExtensionEvent({ id: "example.tool.event.changed", projectId: "project" }, f.runtime);
    await turn();
    expect(f.calls).toHaveLength(admittedCalls);
    expect(open().ok).toBe(true);
    await refreshed;
    expect(f.calls).toHaveLength(admittedCalls + 1);
  } finally {
    held.resolve(Response.json({}));
    await f.dispose();
  }
});

test("a declared read loses access when a deletion barrier retains its old tab", async () => {
  const f = await fixture();
  const workbench = f.core();
  const resource = { extensionId: "example.tool", type: "note", id: "document", projectId: "project" };
  const page = { kind: "page" as const, extensionId: "example.tool", id: "home" };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.pages.registerPage({
    id: "home",
    ref: page,
    path: "",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.views.registerView({ id: "note", title: "Note", body: { kind: "react", render: () => null } });
  workbench.shellPlacements.registerPlacement({
    id: "note",
    region: "side",
    item: {
      kind: "binding",
      binding: {
        view: { kind: "view", id: "note" },
        kinds: [{ kind: "resource-kind", extensionId: "example.tool", id: "note" }],
        cardinality: "one",
      },
    },
  });
  workbench.pageLocations.navigate({ kind: "page", page });
  const identity = workbench.shellPlacements.openPlacement({ placementId: "note", resource });
  const placement = workbench.layout.getActivePanel("side")!;
  const barrier = workbench.resources.onWillRemove(() => [identity]);
  try {
    const frame = f.frame(workbench, { placement, isBackgroundRead: () => true });
    expect((await frame.request())?.data).toEqual({ title: "first" });
    workbench.shell.setSidePanelPresentation("closed");
    workbench.resources.removed(resource);
    expect(workbench.viewers.captureContext(identity).isViewerCurrent?.()).toBe(true);
    await expect(frame.request("refresh")).rejects.toThrow("no longer open");
    expect(f.calls).toHaveLength(1);
  } finally {
    barrier.dispose();
    await f.dispose();
  }
});

test("account changes retire an in-flight dashboard read and reject its captured authority", async () => {
  const f = await fixture();
  const held = Promise.withResolvers<Response>();
  f.hold(held.promise);
  const frame = f.frame();
  const pending = frame.request();
  void pending.catch(() => {});
  const events: string[] = [];
  const stop = subscribeToExtensionEventFeed((event) => events.push(event.id), f.runtime);
  try {
    await f.entered;
    await f.changeAccount();
    const retired = await pending;
    expect(retired).toMatchObject({ retired: true });
    expect(retired?.data).toBeUndefined();
    await expect(frame.request()).rejects.toThrow("closed");
    held.resolve(
      Response.json({
        commandId: "example.tool.command.read",
        extensionId: "example.tool",
        eventIds: ["obsolete.event"],
        outcome: { ok: true, status: "success", value: { title: "private first" } },
      }),
    );
    await turn();
    expect(frame.adapter.seeds().values).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
    expect(events).toEqual(["account.changed"]);
  } finally {
    stop();
    held.resolve(Response.json({}));
    await f.dispose();
  }
});
