import { expect, test } from "bun:test";
import { createWorkbench, type WorkbenchPanelInstance } from "../../model";
import { emptyWorkbenchExtensionMetadata } from "../contributions/extension-contributions";
import type { RegisterWorkbenchExtensionContributionsInput } from "./workbench-extension-host-types";
import {
  createWorkbenchExtensionTabPresentation,
  toWorkbenchPresentationSnapshot,
} from "./workbench-extension-tab-presentation";

test("preparing a tab snapshot starts optional work only when its presentation subscribes", async () => {
  let reads = 0;
  const workbench = createWorkbench();
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async () => ({ label: `Session ${++reads}` }),
    },
    { extensionId: "sessions", placementId: "conversation", queryHandlerId: "title" },
  );
  const instance: WorkbenchPanelInstance = { instanceId: "draft", panelId: "conversation", closable: true };
  let subscription: ReturnType<NonNullable<typeof tab.subscribe>> | undefined;
  try {
    tab.getSnapshot(instance);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(reads).toBe(0);
    subscription = tab.subscribe!(() => {}, instance);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(tab.getSnapshot(instance).label).toBe("Session 1");
    expect(reads).toBe(1);
  } finally {
    if (typeof subscription === "function") subscription();
    else subscription?.dispose();
    tab.dispose();
    await workbench.dispose();
  }
});

test("the selected tab reports when its first controls read stalls and fails", async () => {
  const workbench = createWorkbench();
  const read = Promise.withResolvers<never>();
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: () => read.promise,
    },
    { extensionId: "planner", placementId: "tickets", queryHandlerId: "tickets.tab.query" },
  );
  const instance: WorkbenchPanelInstance = { instanceId: "tickets", panelId: "tickets", closable: true };
  const failed = Promise.withResolvers<void>();
  const subscription = tab.subscribe!(() => {
    if (tab.getSnapshot(instance).loadState === "failed") failed.resolve();
  }, instance);
  try {
    expect(tab.getSnapshot(instance).loadState).toBe("pending");
    read.reject(new Error("The connection was closed."));
    await failed.promise;
    expect(tab.getSnapshot(instance).loadState).toBe("failed");
  } finally {
    if (typeof subscription === "function") subscription();
    else subscription.dispose();
    tab.dispose();
    await workbench.dispose();
  }
});

test("a storage reset refreshes the current tab title without a named extension event", async () => {
  let label = "Original note";
  let reset: (() => void) | undefined;
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench: createWorkbench(),
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async () => ({ label }),
      subscribeRefreshReset: (listener) => {
        reset = listener;
        return { dispose() {} };
      },
    },
    { extensionId: "notes", placementId: "note", queryHandlerId: "note.title", refreshEventIds: ["notes.changed"] },
  );
  const instance: WorkbenchPanelInstance = {
    instanceId: "one",
    panelId: "note",
    closable: true,
    resource: { type: "note", id: "one", label: "Original note" },
  };
  const changes: Array<() => void> = [];
  const subscription = tab.subscribe!(() => changes.shift()?.());
  const loaded = Promise.withResolvers<void>();
  changes.push(loaded.resolve);
  tab.getSnapshot(instance);
  await loaded.promise;
  expect(tab.getSnapshot(instance).label).toBe("Original note");
  label = "Renamed note";
  const refreshed = Promise.withResolvers<void>();
  changes.push(refreshed.resolve);
  try {
    reset!();
    await refreshed.promise;
    expect(tab.getSnapshot(instance).label).toBe("Renamed note");
  } finally {
    if (typeof subscription === "function") subscription();
    else subscription.dispose();
  }
});

test("a reused viewer queries its new resource and rejects an old resource's late tab presentation", async () => {
  const requests: Array<ReturnType<typeof Promise.withResolvers<unknown>>> = [];
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench: createWorkbench(),
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: () => {
        const pending = Promise.withResolvers<unknown>();
        requests.push(pending);
        return pending.promise;
      },
    },
    { extensionId: "notes", placementId: "reader", queryHandlerId: "title" },
  );
  const first: WorkbenchPanelInstance = {
    instanceId: "viewer",
    panelId: "reader",
    closable: true,
    resource: { type: "note", id: "a" },
  };
  const second = { ...first, resource: { type: "note", id: "b" } };
  const firstSubscription = tab.subscribe!(() => {}, first);
  if (typeof firstSubscription === "function") firstSubscription();
  else firstSubscription.dispose();
  const secondSubscription = tab.subscribe!(() => {}, second);
  tab.getSnapshot(first);
  tab.getSnapshot(second);
  expect(requests).toHaveLength(2);
  requests[1].resolve({ label: "B" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(tab.getSnapshot(second).label).toBe("B");
  requests[0].resolve({ label: "A" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(tab.getSnapshot(second).label).toBe("B");
  for (const subscription of [firstSubscription, secondSubscription]) {
    if (typeof subscription === "function") subscription();
    else subscription.dispose();
  }
  tab.dispose();
});

test("keeps the loaded tab title and actions through a failed refresh and recovers on success", async () => {
  const requests: Array<ReturnType<typeof Promise.withResolvers<unknown>>> = [];
  const refreshedRead = Promise.withResolvers<void>();
  let refresh!: (event: { id: string }) => void;
  const input: RegisterWorkbenchExtensionContributionsInput = {
    workbench: createWorkbench(),
    projectId: "project",
    metadata: emptyWorkbenchExtensionMetadata,
    executeCommand: () => {
      const request = Promise.withResolvers<unknown>();
      requests.push(request);
      if (requests.length === 2) refreshedRead.resolve();
      return request.promise;
    },
    subscribeRefreshEvents: (listener: typeof refresh) => {
      refresh = listener;
      return { dispose() {} };
    },
  };
  const tab = createWorkbenchExtensionTabPresentation(input, {
    extensionId: "notes",
    placementId: "note",
    queryHandlerId: "note.title",
    refreshEventIds: ["notes.changed"],
  });
  const instance: WorkbenchPanelInstance = {
    instanceId: "one",
    panelId: "note",
    closable: true,
    resource: { type: "note", id: "one", label: "New note" },
  };
  const updates: Array<ReturnType<typeof Promise.withResolvers<void>>> = [];
  const subscription = tab.subscribe!(() => updates.shift()?.resolve(), instance);
  const first = Promise.withResolvers<void>();
  updates.push(first);
  tab.getSnapshot(instance);
  requests[0].resolve({ label: "Renamed note", menu: [{ id: "note", rows: [{ id: "delete", label: "Delete" }] }] });
  await first.promise;
  await new Promise<void>((resolve) => setImmediate(resolve));
  const saved = tab.getSnapshot(instance);
  refresh({ id: "notes.changed" });
  expect(tab.getSnapshot(instance)).toBe(saved);
  await refreshedRead.promise;
  requests[1].reject(new Error("The new tab presentation was unavailable."));
  await new Promise<void>((resolve) => setImmediate(resolve));
  const failed = tab.getSnapshot(instance);
  expect(failed).toEqual({ ...saved, loadState: "failed" });
  expect(tab.getSnapshot(instance)).toBe(failed);
  refresh({ id: "notes.changed" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  requests[2].resolve({ label: "Updated note", menu: [{ id: "note", rows: [{ id: "delete", label: "Delete" }] }] });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(tab.getSnapshot(instance)).toEqual({ ...saved, label: "Updated note" });
  if (typeof subscription === "function") subscription();
  else subscription.dispose();
});

test("tab readers share one upstream owner and only read the changed resource", async () => {
  const workbench = createWorkbench();
  const reads: string[] = [];
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async (_id, input) => {
        const resource = input.resource!;
        reads.push(resource.id);
        return { label: resource.id };
      },
    },
    { extensionId: "notes", placementId: "note", queryHandlerId: "title" },
  );
  const instance = (id: string): WorkbenchPanelInstance => ({
    instanceId: id,
    panelId: "note",
    closable: true,
    resource: { type: "note", id },
  });
  const a = instance("a");
  const b = instance("b");
  const one = tab.subscribe!(() => {});
  const two = tab.subscribe!(() => {});
  tab.getSnapshot(a);
  tab.getSnapshot(b);
  await new Promise<void>((resolve) => setImmediate(resolve));
  reads.length = 0;
  await workbench.resources.preview.begin(a.resource!, { label: "Updated" }).commit();
  expect(reads).toEqual(["a"]);
  for (const dispose of [one, two]) {
    if (typeof dispose === "function") dispose();
    else dispose.dispose();
  }
});

test("closing a tab releases its active query while the other resource remains subscribed", async () => {
  let refresh!: (event: import("./workbench-extension-refresh").WorkbenchExtensionRefreshEvent) => void;
  const reads: string[] = [];
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench: createWorkbench(),
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async (_id, body) => {
        reads.push(body.resource!.id);
        return { label: body.resource!.id };
      },
      subscribeRefreshEvents: (listener) => {
        refresh = listener;
        return { dispose() {} };
      },
    },
    { extensionId: "notes", placementId: "note", queryHandlerId: "title", refreshEventIds: ["notes.changed"] },
  );
  const a: WorkbenchPanelInstance = {
    instanceId: "a",
    panelId: "note",
    closable: true,
    resource: { type: "note", id: "a" },
  };
  const b = { ...a, instanceId: "b", resource: { type: "note", id: "b" } };
  const stopA = tab.subscribe!(() => {}, a);
  const stopB = tab.subscribe!(() => {}, b);
  tab.getSnapshot(a);
  tab.getSnapshot(b);
  await new Promise<void>((resolve) => setImmediate(resolve));
  if (typeof stopB === "function") stopB();
  else stopB.dispose();
  reads.length = 0;
  refresh({ id: "notes.changed", resourceIds: ["b"] });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(reads).toEqual([]);
  refresh({ id: "notes.changed", resourceIds: ["a"] });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(reads).toEqual(["a"]);
  if (typeof stopA === "function") stopA();
  else stopA.dispose();
});

test("tab presentation follows a viewer's page parameters without reusing another file title", async () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, extensionId: "skills", id: "skill" };
  workbench.pages.registerPage({
    id: "skill",
    ref: page,
    title: "Skill",
    path: "skill",
    modeId: "project",
    params: { file: { type: "string", default: "SKILL.md" } },
    main: { kind: "panels" },
    slots: [],
  });
  const seen: unknown[] = [];
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async (_id, body) => {
        const renderer = (body?.params as { renderer: { pageParams?: { file?: string } } }).renderer;
        seen.push(renderer.pageParams);
        return { label: renderer.pageParams?.file ?? "SKILL.md" };
      },
    },
    { extensionId: "skills", placementId: "skill", queryHandlerId: "filename" },
  );
  const first: WorkbenchPanelInstance = {
    instanceId: "viewer",
    panelId: "skill",
    closable: false,
    resource: { type: "skill", id: "review" },
    pageContext: { page, params: { file: "SKILL.md" } },
  };
  const second = { ...first, pageContext: { page, params: { file: "references/pages.md" } } };
  const firstSubscription = tab.subscribe!(() => {}, first);
  const secondSubscription = tab.subscribe!(() => {}, second);
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(tab.getSnapshot(first).label).toBe("SKILL.md");
    expect(tab.getSnapshot(second).label).toBe("references/pages.md");
    expect(seen).toEqual([{ file: "SKILL.md" }, { file: "references/pages.md" }]);
  } finally {
    for (const subscription of [firstSubscription, secondSubscription]) {
      if (typeof subscription === "function") subscription();
      else subscription.dispose();
    }
    tab.dispose();
    await workbench.dispose();
  }
});

test("an active page's tab presentation rebinds when route parameters change", async () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, extensionId: "skills", id: "skill" };
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.pages.registerPage({
    id: "skill",
    ref: page,
    title: "Skill",
    path: "skill",
    modeId: "project",
    params: { file: { type: "string", default: "SKILL.md" } },
    main: { kind: "panels" },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page });
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async (_id, body) => ({
        label: (body?.params as { renderer: { pageParams: { file: string } } }).renderer.pageParams.file,
      }),
    },
    { extensionId: "skills", placementId: "skill", queryHandlerId: "filename" },
  );
  const instance: WorkbenchPanelInstance = {
    instanceId: "viewer",
    panelId: "skill",
    closable: false,
    placementIdentity: { kind: "page", pageId: "skill", slotId: "main", instanceKey: "one" },
  };
  const subscription = tab.subscribe!(() => {}, instance);
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(tab.getSnapshot(instance).label).toBe("SKILL.md");
    workbench.pageLocations.navigate({ kind: "page", page, params: { file: "references/pages.md" } });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(tab.getSnapshot(instance).label).toBe("references/pages.md");
  } finally {
    if (typeof subscription === "function") subscription();
    else subscription.dispose();
    tab.dispose();
    await workbench.dispose();
  }
});

test("a tab without its own label leaves the title to its resource", () => {
  for (const label of [undefined, null, "", { $l10n: "note.title", default: "" }])
    expect(
      toWorkbenchPresentationSnapshot(
        { label, indicator: { icon: "dot", label }, menu: [{ id: "views", label, rows: [] }] },
        "example.notes",
      ),
    ).toEqual({
      label: undefined,
      icon: undefined,
      indicator: { icon: "dot", color: undefined, label: undefined },
      menu: [{ id: "views", label: undefined, rows: [] }],
    });
  expect(toWorkbenchPresentationSnapshot({ label: "Recover before closing" }, "example.notes").label).toBe(
    "Recover before closing",
  );
});

test("a removed resource's tab keeps the title it last showed", async () => {
  let presentation: Record<string, unknown> = { label: "Recover before closing" };
  let reset: (() => void) | undefined;
  const answeredWithoutLabel = Promise.withResolvers<void>();
  const workbench = createWorkbench();
  const tab = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async () => {
        if (!presentation.label) queueMicrotask(answeredWithoutLabel.resolve);
        return presentation;
      },
      subscribeRefreshReset: (listener) => {
        reset = listener;
        return { dispose() {} };
      },
    },
    { extensionId: "notes", placementId: "note", queryHandlerId: "note.title", refreshEventIds: ["notes.changed"] },
  );
  const instance: WorkbenchPanelInstance = {
    instanceId: "one",
    panelId: "note",
    closable: true,
    resource: { type: "note", id: "one", label: "Stale resource label" },
  };
  const changes: Array<() => void> = [];
  const subscription = tab.subscribe!(() => changes.shift()?.());
  try {
    const loaded = Promise.withResolvers<void>();
    changes.push(loaded.resolve);
    tab.getSnapshot(instance);
    await loaded.promise;
    expect(tab.getSnapshot(instance).label).toBe("Recover before closing");
    // The note is removed: its tab query now answers without a label.
    presentation = {};
    reset!();
    await answeredWithoutLabel.promise;
    // The label-less answer settles to the same title, so observers see no change.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tab.getSnapshot(instance).label).toBe("Recover before closing");
  } finally {
    if (typeof subscription === "function") subscription();
    else subscription.dispose();
    await workbench.dispose();
  }
});

test("live view queries see new metadata even when the resource key stays the same", async () => {
  const workbench = createWorkbench();
  const seen: unknown[] = [];
  const source = createWorkbenchExtensionTabPresentation(
    {
      workbench,
      projectId: "project",
      metadata: emptyWorkbenchExtensionMetadata,
      executeCommand: async (_id, input) => {
        seen.push(input?.resource?.metadata?.canStop);
        return { content: [] };
      },
    },
    { liveContent: true, extensionId: "test", placementId: "machine", queryHandlerId: "query" },
  );
  try {
    for (const canStop of [true, false]) {
      const instance = {
        instanceId: "test",
        panelId: "machine",
        closable: true,
        resource: { type: "machine", id: "1", metadata: { canStop } },
      };
      const subscription = source.subscribe!(() => {}, instance);
      await new Promise<void>((resolve) => setImmediate(resolve));
      if (typeof subscription === "function") subscription();
      else subscription?.dispose();
    }
    expect(seen).toEqual([true, false]);
  } finally {
    source.dispose();
  }
});
