import { expect, test } from "bun:test";
import type { PstdioClient } from "@pstdio/sdk/client";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { createWorkbench } from "../../model";
import { createChangeStore, installResourceChanges } from "./change-store";

test("rows and tabs share bounded reads and discard stale results after a scoped refresh", async () => {
  const ref = (i: number) => ({ extensionId: "example.notes", projectId: "project", type: "note", id: String(i) });
  const pages: string[][] = [];
  const first = Promise.withResolvers<void>();
  const api: PstdioClient["resourceChanges"] = {
    forNavigationItem: async () => false,
    query: async (_project, refs) => {
      pages.push(refs.map((r) => r.id));
      const stale = pages.length === 1;
      if (stale) await first.promise;
      return refs.map((resource) => ({
        resource,
        stamp: { lineage: "edition", revision: "2" },
        changedSinceSeen: stale,
      }));
    },
    read: async () => {
      throw Error("A list must not read content");
    },
    acknowledge: async () => {
      throw Error("A list must not acknowledge content");
    },
  };
  const store = createChangeStore("project", api, [ref(1)]);
  const seen: boolean[] = [];
  const observe = (resource: ResourceRef) => store.subscribe(resource, () => seen.push(store.changed(resource)));
  const release = Array.from({ length: 53 }, (_, i) => observe(ref(i)));
  release.push(observe(ref(0)));
  await Promise.resolve();
  expect(pages[0]).toHaveLength(50);
  store.refresh((_key, resource) => resource.id === "0");
  first.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(pages.map((p) => p.length)).toEqual([50, 4]);
  expect(store.changed(ref(0))).toBe(false);
  expect(store.changed(ref(1))).toBe(true);
  expect(seen).toHaveLength(49);
  for (const stop of release) stop();
  store.refresh();
  await Promise.resolve();
  expect(pages.length).toBe(2);
  store.dispose();
});

test("an account switch immediately retires the prior reader's dots and held responses", async () => {
  const workbench = createWorkbench();
  const resource = { extensionId: "example.notes", projectId: "project", type: "note", id: "one" };
  let refresh!: (event: { id: string }) => void;
  let calls = 0;
  const held = Promise.withResolvers<void>();
  const registration = installResourceChanges({
    projectId: "project",
    workbench,
    metadata: { resourceChangeProviders: [{ ...resource, refreshEvents: [] }] },
    subscribeRefreshEvents: (listener) => {
      refresh = listener;
      return { dispose() {} };
    },
    resourceChanges: {
      forNavigationItem: async () => false,
      query: async (_project, refs) => {
        const current = ++calls;
        if (current === 2) await held.promise;
        return refs.map((resource) => ({
          resource,
          stamp: { lineage: "edition", revision: "2" },
          changedSinceSeen: current < 3,
        }));
      },
      read: async () => {
        throw Error("No duplicate content read");
      },
      acknowledge: async () => {
        throw Error("Lists never acknowledge");
      },
    },
  });
  const { resourceChangesFor } = await import("./change-store");
  const store = resourceChangesFor(workbench)!;
  const stop = store.subscribe(resource, () => {});
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await settle();
    expect(store.changed(resource)).toBe(true);
    store.refresh();
    await settle();
    refresh({ id: "account.changed" });
    expect(store.changed(resource)).toBe(false);
    held.resolve();
    await settle();
    expect(store.changed(resource)).toBe(false);
    expect(calls).toBe(3);
  } finally {
    held.resolve();
    stop();
    registration.dispose();
    await workbench.dispose();
  }
});

test("the Sessions entry updates without mounted session rows", async () => {
  const workbench = createWorkbench();
  const provider = { extensionId: "pstdio", type: "session", refreshEvents: ["pstdio.event.sessions-changed"] };
  const itemId = "pstdio.session-browser.navigation-item.sessions";
  let emit!: (event: { id: string; resourceIds?: string[] }) => void;
  let unseen = false;
  const requests: string[] = [];
  const registration = installResourceChanges({
    projectId: "project",
    workbench,
    metadata: {
      resourceChangeProviders: [provider],
      navigationItems: [
        {
          id: itemId,
          extensionId: "pstdio.session-browser",
          owner: { kind: "mode", extensionId: "pstdio", id: "project" },
          slot: "content",
          label: "Sessions",
          action: { kind: "page", page: { kind: "page", extensionId: "pstdio.session-browser", id: "browse" } },
          activityRefreshEvents: provider.refreshEvents,
        },
      ],
    },
    subscribeRefreshEvents: (listener) => {
      emit = listener;
      return { dispose() {} };
    },
    resourceChanges: {
      forNavigationItem: async (_projectId, id) => {
        requests.push(id);
        return unseen;
      },
      query: async () => {
        throw Error("No session rows are mounted");
      },
      read: async () => {
        throw Error("Navigation cannot read content");
      },
      acknowledge: async () => {
        throw Error("Navigation cannot acknowledge content");
      },
    },
  });
  const { resourceChangesFor } = await import("./change-store");
  const store = resourceChangesFor(workbench)!;
  const updates: boolean[] = [];
  const stop = store.subscribeNavigation(itemId, () => updates.push(store.navigationChanged(itemId)));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await settle();
    expect(store.navigationChanged(itemId)).toBe(false);
    unseen = true;
    emit({ id: provider.refreshEvents[0]!, resourceIds: ["session"] });
    await settle();
    unseen = false;
    emit({ id: "pstdio.event.resource-seen-changed", resourceIds: ["session"] });
    await settle();
    expect(updates).toEqual([true, false]);
    expect(requests).toEqual([itemId, itemId, itemId]);
  } finally {
    stop();
    registration.dispose();
    await workbench.dispose();
  }
});

test("the Sessions entry shows each completed walk while sessions keep changing", async () => {
  const walks: ((changed: boolean) => void)[] = [];
  const api: PstdioClient["resourceChanges"] = {
    forNavigationItem: () => new Promise<boolean>((resolve) => walks.push(resolve)),
    query: async () => [],
    read: async () => {
      throw Error("Navigation cannot read content");
    },
    acknowledge: async () => {
      throw Error("Navigation cannot acknowledge content");
    },
  };
  const store = createChangeStore("project", api, [{ extensionId: "pstdio", type: "session" }]);
  const itemId = "pstdio.session-browser.navigation-item.sessions";
  const sessionsChanged = () =>
    store.refresh(
      () => false,
      () => true,
    );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const stop = store.subscribeNavigation(itemId, () => {});
  try {
    await settle();
    sessionsChanged();
    walks[0]!(true);
    await settle();
    expect(store.navigationChanged(itemId)).toBe(true);
    sessionsChanged();
    walks[1]!(false);
    await settle();
    expect(store.navigationChanged(itemId)).toBe(false);
    walks[2]!(false);
    await settle();
    expect(walks).toHaveLength(3);
  } finally {
    stop();
    store.dispose();
  }
});

test("the Sessions entry walks again only for activity, archiving, membership or seen changes", async () => {
  const workbench = createWorkbench();
  const sessionsChanged = "pstdio.event.sessions-changed";
  const navigationOnly = "pstdio.event.session-navigation-changed";
  const itemId = "pstdio.session-browser.navigation-item.sessions";
  const resource = { id: "session", type: "session", extensionId: "pstdio", projectId: "project" };
  let emit!: (event: { id: string; resourceIds?: string[]; changedFields?: string[]; membership?: boolean }) => void;
  let walks = 0;
  const registration = installResourceChanges({
    projectId: "project",
    workbench,
    metadata: {
      resourceChangeProviders: [{ extensionId: "pstdio", type: "session", refreshEvents: [sessionsChanged] }],
      navigationItems: [
        {
          id: itemId,
          extensionId: "pstdio.session-browser",
          owner: { kind: "mode", extensionId: "pstdio", id: "project" },
          slot: "content",
          label: "Sessions",
          action: { kind: "page", page: { kind: "page", extensionId: "pstdio.session-browser", id: "browse" } },
          activityRefreshEvents: [sessionsChanged, navigationOnly],
          activityRefreshFields: ["change_positions", "archived"],
        },
      ],
    },
    subscribeRefreshEvents: (listener) => {
      emit = listener;
      return { dispose() {} };
    },
    resourceChanges: {
      forNavigationItem: async () => {
        walks++;
        return false;
      },
      query: async () => [],
      read: async () => {
        throw Error("Navigation cannot read content");
      },
      acknowledge: async () => ({ resource, stamp: { lineage: "session", revision: "1" }, changedSinceSeen: false }),
    },
  });
  const { resourceChangesFor } = await import("./change-store");
  const store = resourceChangesFor(workbench)!;
  const stop = store.subscribeNavigation(itemId, () => {});
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const walksAfter = async (change: () => unknown) => {
    const before = walks;
    await change();
    await settle();
    return walks - before;
  };
  const changed = (changedFields: string[], membership = false) =>
    emit({ id: sessionsChanged, resourceIds: ["session"], changedFields, membership });
  try {
    await settle();
    expect(walks).toBe(1);
    expect(await walksAfter(() => emit({ id: navigationOnly }))).toBe(1);
    expect(await walksAfter(() => changed(["status", "usage_json", "updated_at"]))).toBe(0);
    expect(await walksAfter(() => changed(["title", "updated_at"]))).toBe(0);
    expect(await walksAfter(() => changed(["change_positions", "updated_at"]))).toBe(1);
    expect(await walksAfter(() => changed(["archived", "updated_at"]))).toBe(1);
    expect(await walksAfter(() => changed(["id", "title", "created_at"], true))).toBe(1);
    expect(await walksAfter(() => emit({ id: sessionsChanged, resourceIds: ["session"] }))).toBe(1);
    expect(await walksAfter(() => store.observe(resource, "receipt", new AbortController().signal))).toBe(0);
    expect(await walksAfter(() => emit({ id: "pstdio.event.resource-seen-changed", resourceIds: ["session"] }))).toBe(
      1,
    );
  } finally {
    stop();
    registration.dispose();
    await workbench.dispose();
  }
});
