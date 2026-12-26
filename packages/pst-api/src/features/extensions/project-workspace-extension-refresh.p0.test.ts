import { expect, test } from "bun:test";
import { refreshResourceAnchorEndpoints } from "../../services/resource-anchor-events";
import { EventBus, type SyncEvent } from "../sync/event-bus";
import { subscribeProjectWorkspaceExtensionRefresh } from "./project-workspace-extension-refresh";

const setup = () => {
  const eventBus = new EventBus();
  const invalidations: unknown[] = [];
  let refreshes = 0;
  const unsubscribe = subscribeProjectWorkspaceExtensionRefresh({
    eventBus,
    invalidate: (input) => invalidations.push(input),
    refreshWatchers: () => {
      refreshes++;
    },
  });
  return { eventBus, invalidations, unsubscribe, refreshes: () => refreshes };
};

test("refreshes project extensions when the default folder becomes ready", () => {
  const state = setup();
  const home = {
    id: "home",
    project_id: "project-1",
    is_default: true,
    execution_kind: "local",
    root_path: "/folder",
    initializing: false,
    setup_error: null,
    provider_state: "ready",
  };
  state.eventBus.emit("workspaces", "set", home);
  expect(state.refreshes()).toBe(1);
  expect(state.invalidations).toEqual([{ projectId: "project-1", reason: "project_workspace_changed" }]);
  state.unsubscribe();
  state.eventBus.emit("workspaces", "set", home);
  expect(state.refreshes()).toBe(1);
});

test("linking a ticket refreshes the project folder without retiring the command that linked it", async () => {
  const state = setup();
  const home = {
    id: "home",
    project_id: "project-1",
    is_default: true,
    execution_kind: "local",
    root_path: "/folder",
    initializing: false,
    setup_error: null,
    provider_state: "ready",
  };
  const received: SyncEvent[] = [];
  state.eventBus.subscribe((event) => received.push(event));
  // The link may be the first event for an already provisioned folder after a host restart.
  await refreshResourceAnchorEndpoints(
    state.eventBus,
    [
      {
        source: { type: "workspace", id: home.id, extensionId: "pstdio", projectId: home.project_id },
        target: {
          type: "ticket",
          id: "ticket-1",
          extensionId: "pstdio.planner",
          projectId: home.project_id,
          role: "context",
        },
      },
    ],
    { workspace: async () => home },
  );
  expect(received).toEqual([{ table: "workspaces", op: "set", data: home, seq: 1 }]);
  expect(state.eventBus.getSince(0)).toEqual(received);
  expect(state.invalidations).toEqual([]);
  expect(state.refreshes()).toBe(0);
  state.eventBus.emit("workspaces", "set", { ...home, root_path: "/moved" });
  expect(state.invalidations).toEqual([{ projectId: "project-1", reason: "project_workspace_changed" }]);
  expect(state.refreshes()).toBe(1);
  state.unsubscribe();
});

test("waits for folder initialization before starting extension watchers", () => {
  const state = setup();
  const home = {
    id: "home",
    project_id: "project-1",
    is_default: true,
    execution_kind: "local",
    root_path: "/folder",
    initializing: false,
    setup_error: null,
    provider_state: "ready",
  };
  for (const patch of [
    { initializing: true },
    { setup_error: "Failed" },
    { is_default: false },
    { execution_kind: "remote", root_path: null },
    { provider_state: "provisioning" },
  ])
    state.eventBus.emit("workspaces", "set", { ...home, ...patch });
  state.eventBus.emit("sessions", "set", { id: "session" });
  expect(state.refreshes()).toBe(0);
});

test("ignores folders that belong to another device", () => {
  const state = setup();
  state.eventBus.emit("workspaces", "set", {
    id: "other-home",
    project_id: "project-1",
    is_default: true,
    execution_kind: "local",
    root_path: "/other-device/folder",
    initializing: false,
    setup_error: null,
    provider_state: "ready",
    device: { ownerId: "owner", id: "other-device", name: "Laptop" },
  });
  expect(state.refreshes()).toBe(0);
  expect(state.invalidations).toEqual([]);
});

test("keeps extensions loaded when a workspace is deleted", () => {
  const state = setup();
  // Deleting a workspace never changes the default folder that extensions load from.
  state.eventBus.emit("workspaces", "delete", { id: "feature-workspace" });
  expect(state.refreshes()).toBe(0);
  expect(state.invalidations).toEqual([]);
});
