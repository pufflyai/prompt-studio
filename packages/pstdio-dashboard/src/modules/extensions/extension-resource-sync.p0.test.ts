import { describe, expect, test } from "bun:test";
import type { CommandExecutionResult } from "@pstdio/sdk/api";
import { viewDataEvents } from "@pstdio/sdk/extensions";
import { publishExtensionEvent, publishExtensionEventReset } from "@/shared/extensions/extension-webview-broadcast";
import { createWorkbench, type ResourceRef } from "@/workbench/public/index";
import { watchOpenExtensionResource } from "./extension-resource-sync";

import { extensionId, openNoteWorkbench, page, projectId, settle } from "./extension-resource-sync.fixture";

describe("removed extension resources", () => {
  test("closes a missing pasted resource whose owner is inferred by the resolver", async () => {
    const fixture = openNoteWorkbench(() => null);
    const landing = { kind: "page" as const, extensionId, id: "notes-landing" };
    fixture.workbench.pages.registerPage({
      id: landing.id,
      ref: landing,
      path: "notes-landing",
      modeId: "project",
      slots: [],
      main: { kind: "view", view: { kind: "view", id: "note" }, cardinality: "one" },
    });
    const resource = { type: "note", id: "missing-pasted-note" };
    fixture.workbench.pageLocations.navigate({ kind: "page", page, resource, parent: { kind: "page", page: landing } });
    await settle();
    expect(fixture.workbench.getPrimaryResource()).toBeUndefined();
    expect(fixture.workbench.resources.wasRemovedSince(resource, 0)).toBe(true);
    fixture.dispose();
  });

  test.each([
    "event",
    "reset",
  ])("closes the current resource when its owner reports deletion after %s", async (trigger) => {
    let deleted = false;
    const fixture = openNoteWorkbench((resource) => (deleted ? null : resource));
    const resource = { type: "note", id: "deleted", extensionId, projectId, label: "Deleted note" };
    const landing = { kind: "page" as const, extensionId, id: "notes-landing" };
    fixture.workbench.pages.registerPage({
      id: landing.id,
      ref: landing,
      path: "notes-landing",
      modeId: "project",
      slots: [],
      main: { kind: "view", view: { kind: "view", id: "note" }, cardinality: "one" },
    });
    fixture.workbench.pageLocations.navigate({ kind: "page", page, resource, parent: { kind: "page", page: landing } });
    await settle();
    const before = fixture.workbench.resources.getRemovalVersion();
    deleted = true;
    if (trigger === "reset") publishExtensionEventReset({ projectId });
    else publishExtensionEvent({ id: `${extensionId}.event.notes.changed`, projectId });
    await settle();
    expect(fixture.workbench.resources.wasRemovedSince(resource, before)).toBe(true);
    expect(fixture.workbench.getPrimaryResource()?.id).not.toBe(resource.id);
    fixture.dispose();
  });

  test.each([
    "event",
    "reset",
  ])("closes a deleted background tab without selecting another resource after %s", async (trigger) => {
    let deleted = false;
    const fixture = openNoteWorkbench((resource) => (deleted && resource.id === "deleted" ? null : resource));
    const panel = { kind: "placement" as const, id: "notes", extensionId };
    fixture.workbench.modePlacements.registerPlacement({
      id: "notes",
      ref: panel,
      modeId: "project",
      region: "side",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "note" }],
          view: { kind: "view", id: "note" },
          cardinality: "many",
        },
      },
    });
    fixture.open({ type: "note", id: "primary", extensionId, projectId });
    for (const id of ["deleted", "selected"])
      fixture.workbench.modePlacements.openPlacement({
        panel,
        resource: { type: "note", id, extensionId, projectId },
        open: "pin",
      });
    const selectedTab = fixture.workbench.layout
      .getLayout()
      .regions.side.widgets.find((tab) => tab.resource?.id === "selected")!;
    fixture.workbench.layout.activatePanel(selectedTab.widgetId);
    await settle();
    const selected = fixture.workbench.layout.getLayout().activeWidgetId;
    deleted = true;
    if (trigger === "reset") publishExtensionEventReset({ projectId });
    else publishExtensionEvent({ id: `${extensionId}.event.notes.changed`, projectId });
    await settle();
    const tabs = fixture.workbench.layout.getLayout().regions.side.widgets;
    expect(tabs.map((tab) => tab.resource?.id)).toEqual(["selected"]);
    expect(fixture.workbench.layout.getLayout().activeWidgetId).toBe(selected);
    expect(fixture.workbench.getPrimaryResource()?.id).toBe("primary");
    fixture.dispose();
  });
});

describe("open extension resource sync", () => {
  test.each([
    `${extensionId}.event.notes.changed`,
    `${extensionId}.notes.changed`,
    viewDataEvents.workspacesChanged.id,
    "reset",
  ])("refreshes all placements after %s", async (eventId) => {
    let writable = true;
    const { workbench, open } = openNoteWorkbench((resource) => ({
      ...resource,
      label: writable ? "Original" : "Renamed",
      metadata: { writable },
    }));
    const panel = { kind: "placement" as const, id: "notes", extensionId };
    workbench.modePlacements.registerPlacement({
      id: "notes",
      ref: panel,
      modeId: "project",
      region: "side",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "note" }],
          view: { kind: "view", id: "note" },
          cardinality: "many",
        },
      },
    });
    const resource = { type: "note", id: "a", extensionId, projectId, label: "Original" };
    open(resource);
    workbench.modePlacements.openPlacement({ panel, resource, open: "pin" });
    await settle();
    const selected = workbench.layout.getLayout().activeWidgetId;
    writable = false;
    if (eventId === "reset") publishExtensionEventReset({ projectId });
    else publishExtensionEvent({ id: eventId, projectId });
    await settle();
    const duplicate = workbench.layout.getLayout().regions.side.widgets[0]?.resource;
    expect(duplicate).toMatchObject({ label: "Renamed", metadata: { writable: false } });
    expect(workbench.layout.getLayout().activeWidgetId).toBe(selected);
    expect(workbench.getPrimaryResource()?.id).toBe("a");
  });
  test.each([
    false,
    true,
  ])("refreshes an inactive resource tab without selecting it (batch only: %s)", async (batchOnly) => {
    let writable = true;
    const { workbench, open } = openNoteWorkbench(
      (resource) => ({ ...resource, metadata: { writable } }),
      false,
      batchOnly,
    );
    workbench.modePlacements.registerPlacement({
      id: "notes",
      ref: { kind: "placement", id: "notes", extensionId },
      modeId: "project",
      region: "side",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "note" }],
          view: { kind: "view", id: "note" },
          cardinality: "many",
        },
      },
    });
    open({ type: "note", id: "a", extensionId, projectId });
    const panel = { kind: "placement" as const, id: "notes", extensionId };
    workbench.modePlacements.openPlacement({
      panel,
      resource: { type: "note", id: "b", extensionId, projectId },
      open: "pin",
    });
    workbench.modePlacements.openPlacement({
      panel,
      resource: { type: "note", id: "c", extensionId, projectId },
      open: "pin",
    });
    await settle();
    const selected = workbench.layout.getLayout().activeWidgetId;
    writable = false;
    publishExtensionEvent({ id: `${extensionId}.event.notes.changed`, projectId });
    await settle();
    const tab = workbench.layout.getLayout().regions.side.widgets.find((placement) => placement.resource?.id === "b");
    expect(tab?.resource?.metadata).toMatchObject({ writable: false });
    expect(workbench.layout.getLayout().activeWidgetId).toBe(selected);
    expect(workbench.getPrimaryResource()?.id).toBe("a");
  });
  test("shows the extension's current reference for the open resource", async () => {
    const { workbench, open, resolved } = openNoteWorkbench((resource) => ({
      ...resource,
      label: "Current title",
      metadata: { ...resource.metadata, archived: true },
    }));

    open({ type: "note", id: "n1", label: "Saved title", metadata: { documentId: "body" } });
    await settle();

    expect(resolved).toEqual([expect.objectContaining({ type: "note", id: "n1", metadata: { documentId: "body" } })]);
    expect(workbench.getPrimaryResource()).toMatchObject({
      label: "Current title",
      metadata: { documentId: "body", archived: true },
    });
  });

  test("keeps the open resource's identity when the resolver leaves it out", async () => {
    const { workbench, open } = openNoteWorkbench((resource) => ({
      type: resource.type,
      id: resource.id,
      label: "Renamed",
    }));

    open({ type: "note", id: "n1", extensionId, projectId, label: "Saved title" });
    await settle();

    expect(workbench.getPrimaryResource()).toMatchObject({ id: "n1", extensionId, projectId, label: "Renamed" });
  });

  test("resolves the open resource again after its extension emits an event", async () => {
    let archived = false;
    const { workbench, open, resolved } = openNoteWorkbench((resource) => ({ ...resource, metadata: { archived } }));
    open({ type: "note", id: "n1" });
    await settle();

    archived = true;
    publishExtensionEvent({ id: `${extensionId}.event.notes.changed`, projectId });
    await settle();

    expect(resolved).toHaveLength(2);
    expect(workbench.getPrimaryResource()?.metadata).toMatchObject({ archived: true });
  });

  test("drops a result for a resource that is no longer open", async () => {
    let finishFirst: (value: ResourceRef) => void = () => undefined;
    const { workbench, open } = openNoteWorkbench((resource) =>
      resource.id === "n1"
        ? new Promise<ResourceRef>((resolve) => {
            finishFirst = resolve;
          })
        : resource,
    );
    open({ type: "note", id: "n1", label: "First" });
    await settle();
    open({ type: "note", id: "n2", label: "Second" });
    await settle();

    finishFirst({ type: "note", id: "n1", label: "First, renamed" });
    await settle();

    expect(workbench.getPrimaryResource()).toMatchObject({ id: "n2", label: "Second" });
  });
});

test("same-kind open resources resolve through their own extension and refresh when the owner changes", async () => {
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  workbench.views.registerView({ id: "note", title: "Note", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "note",
    ref: page,
    path: "note",
    modeId: "project",
    resource: { kinds: [{ kind: "resource-kind", id: "note" }] },
    main: { kind: "panels", empty: { kind: "view", id: "note" } },
    slots: [],
  });
  const calls: string[] = [];
  const owners = ["acme.notes", "acme.art"];
  watchOpenExtensionResource(workbench, {
    projectId,
    metadata: {
      resourceKinds: owners.map((extensionId) => ({
        id: "note",
        localId: "note",
        extensionId,
        resolveCommand: `${extensionId}.command.resolve`,
        menuSlots: [],
      })),
    },
    executeCommand: async (_project, commandId, body) => {
      calls.push(commandId);
      const resource = (body as { resource: ResourceRef }).resource;
      return {
        commandId,
        extensionId: resource.extensionId,
        outcome: { ok: true, status: "success", value: { ...resource, label: commandId } },
      } as CommandExecutionResult;
    },
  });
  workbench.pageLocations.setProject(projectId);
  for (const extensionId of owners) {
    workbench.pageLocations.navigate({
      kind: "page",
      page,
      resource: { type: "note", id: "same", projectId, extensionId },
    });
    await settle();
    expect(workbench.getPrimaryResource()?.label).toBe(`${extensionId}.command.resolve`);
  }
  expect(calls).toEqual(owners.map((owner) => `${owner}.command.resolve`));
});

test("keeps the open-resource resolver when a kind also resolves linked-resource batches", async () => {
  const { workbench, open, resolved } = openNoteWorkbench(
    (resource) => ({ ...resource, label: "Current document" }),
    true,
  );
  open({ type: "note", id: "n1", label: "Old document" });
  await settle();
  expect(resolved).toHaveLength(1);
  expect(workbench.getPrimaryResource()?.label).toBe("Current document");
});
