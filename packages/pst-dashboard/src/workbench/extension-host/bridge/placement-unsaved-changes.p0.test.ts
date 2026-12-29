import { expect, test } from "bun:test";
import { createHostCapabilityGate } from "pst-extensions/bridge/contract";
import { createHostEventPublisher } from "pst-extensions/bridge/host";
import { createWorkbench } from "../../model";
import { createResourceViewerFixture } from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { hasPlacementUnsavedChanges } from "../../model/registries/layout/placement-unsaved-changes";
import { getBridgeWebviewHostEventPublisher } from "./bridge-webview-renderer";
import { createWorkbenchWebviewHostCapabilities } from "./webview-host-capabilities";

const declared = ["placement.setUnsavedChanges"];

const setup = () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, id: "notes", extensionId: "acme.notes" };
  workbench.modes.registerMode({ id: "review", activate: () => undefined });
  workbench.views.registerView({ id: "notes", title: "Notes", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "notes",
    ref: page,
    title: "Notes",
    path: "notes",
    modeId: "review",
    view: { kind: "view", id: "notes" },
  });
  for (const id of ["editor", "inspector"])
    workbench.modePlacements.registerPlacement({
      id,
      ref: { kind: "placement", extensionId: "acme.notes", id },
      modeId: "review",
      region: "side",
      item: { kind: "view", view: { kind: "view", id: "notes" }, presence: "open" },
    });
  workbench.pageLocations.setProject("project-1");
  workbench.pageLocations.navigate({ kind: "page", page });
  const tabs = () => workbench.layout.getLayout().regions.side.widgets;
  const connect = (index: number) => {
    const placement = tabs()[index]!;
    const hostEvents = createHostEventPublisher();
    hostEvents.bind(() => undefined);
    const capabilities = createWorkbenchWebviewHostCapabilities({
      workbench,
      hostEvents,
      placement: toPanelInstance(placement),
    });
    const gate = createHostCapabilityGate({ capabilities, declaredCapabilities: declared });
    const report = (unsaved: boolean) => gate.call({ method: "placement.setUnsavedChanges", params: { unsaved } });
    return { placement, hostEvents, report };
  };
  const unsaved = (widgetId: string) => {
    const placement = findPlacement(workbench, widgetId);
    return placement ? hasPlacementUnsavedChanges(workbench, placement) : false;
  };
  return { workbench, tabs, connect, unsaved };
};

const findPlacement = (workbench: ReturnType<typeof createWorkbench>, widgetId: string) =>
  Object.values(workbench.layout.getLayout().regions)
    .flatMap((region) => region.widgets)
    .find((widget) => widget.widgetId === widgetId);

test("an editor shows and clears unsaved changes on its own tab only", async () => {
  const { connect, unsaved } = setup();
  const editor = connect(0);
  const inspector = connect(1);
  await editor.report(true);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  expect(unsaved(inspector.placement.widgetId)).toBe(false);
  // Another editor cannot clear a report it does not own.
  await inspector.report(false);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  await editor.report(false);
  expect(unsaved(editor.placement.widgetId)).toBe(false);
});

test("reporting requires a declaration and a boolean, and rejects a caller-supplied placement", async () => {
  const { workbench, tabs, unsaved } = setup();
  const hostEvents = createHostEventPublisher();
  const capabilities = createWorkbenchWebviewHostCapabilities({
    workbench,
    hostEvents,
    placement: toPanelInstance(tabs()[0]!),
  });
  const undeclared = createHostCapabilityGate({ capabilities });
  await expect(undeclared.call({ method: "placement.setUnsavedChanges", params: { unsaved: true } })).rejects.toThrow(
    "did not declare",
  );
  const gate = createHostCapabilityGate({ capabilities, declaredCapabilities: declared });
  for (const params of [{}, { unsaved: "yes" }, { unsaved: true, placementId: tabs()[1]!.widgetId }])
    await expect(gate.call({ method: "placement.setUnsavedChanges", params })).rejects.toMatchObject({
      code: "invalid_params",
    });
  expect(tabs().some((tab) => unsaved(tab.widgetId))).toBe(false);
});

test("the report stays with the live editor when its tab is inactive or moves", async () => {
  const { workbench, connect, unsaved } = setup();
  const editor = connect(0);
  const inspector = connect(1);
  await editor.report(true);
  workbench.layout.activatePanel(inspector.placement.widgetId);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  const destination = workbench.getPanelDestinations(editor.placement.widgetId).find((region) => region !== "side");
  expect(destination).toBeDefined();
  workbench.movePanel(editor.placement.widgetId, destination!);
  const moved = findPlacement(workbench, editor.placement.widgetId);
  expect(workbench.layout.getLayout().regions[destination!].widgets).toContain(moved!);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
});

test("disposing the editor removes its report and stale reports cannot reach a replacement", async () => {
  const { workbench, connect, unsaved } = setup();
  const editor = connect(0);
  await editor.report(true);
  editor.hostEvents.unbind();
  expect(unsaved(editor.placement.widgetId)).toBe(false);

  const replacement = connect(0);
  await expect(editor.report(true)).rejects.toThrow();
  expect(unsaved(replacement.placement.widgetId)).toBe(false);
  await replacement.report(true);
  await expect(editor.report(false)).rejects.toThrow();
  expect(unsaved(replacement.placement.widgetId)).toBe(true);
  await workbench.closePlacement(replacement.placement.placementIdentity!);
  await expect(replacement.report(true)).rejects.toThrow();
});

test("rebinding the view to another resource does not transfer the old report", async () => {
  const { workbench, connect, unsaved } = setup();
  const id = workbench.layout.getLayout().regions.side.widgets[0]!.widgetId;
  const bind = (resourceId: string) =>
    workbench.layout.updateWidgetPlacement(id, { resource: { type: "note", id: resourceId } });
  bind("one");
  const editor = connect(0);
  await editor.report(true);
  expect(unsaved(id)).toBe(true);
  const completeSave = () => editor.report(false);
  expect(bind("two").resource?.id).toBe("two");
  expect(unsaved(id)).toBe(false);
  const replacement = connect(0);
  await replacement.report(true);
  await expect(completeSave()).rejects.toThrow();
  expect(unsaved(id)).toBe(true);
  await expect(editor.report(true)).rejects.toThrow();
  const stale = createWorkbenchWebviewHostCapabilities({
    workbench,
    placement: toPanelInstance(editor.placement),
    hostEvents: editor.hostEvents,
  });
  await expect(Promise.resolve().then(() => stale["placement.setUnsavedChanges"]({ unsaved: true }))).rejects.toThrow();
  bind("one");
  expect(unsaved(id)).toBe(false);
});

test("the same guest can clear its report after a Side to Main ownership transfer", async () => {
  const { w, openSide, openMain, side } = createResourceViewerFixture();
  await openSide("a");
  const source = side();
  const hostEvents = getBridgeWebviewHostEventPublisher(w, source);
  hostEvents.bind(() => undefined);
  const capabilities = createWorkbenchWebviewHostCapabilities({ workbench: w, placement: source, hostEvents });
  await capabilities["placement.setUnsavedChanges"]({ unsaved: true });
  await openMain("a");
  const destination = w.pages.getContent()!;
  expect(destination.widgetId).not.toBe(source.instanceId);
  expect(getBridgeWebviewHostEventPublisher(w, toPanelInstance(destination))).toBe(hostEvents);
  expect(hasPlacementUnsavedChanges(w, destination)).toBe(true);
  await capabilities["placement.setUnsavedChanges"]({ unsaved: false });
  expect(hasPlacementUnsavedChanges(w, destination)).toBe(false);
  w.dispose();
});

test("an editor cannot report across projects with matching tab identities", async () => {
  const { workbench, tabs, connect, unsaved } = setup();
  const other = setup();
  const editor = connect(0);
  await editor.report(true);
  expect(other.unsaved(editor.placement.widgetId)).toBe(false);
  const capabilities = createWorkbenchWebviewHostCapabilities({
    workbench,
    placement: toPanelInstance(tabs()[0]!),
    hostEvents: editor.hostEvents,
    projectId: "other",
  });
  await expect(
    Promise.resolve().then(() => capabilities["placement.setUnsavedChanges"]({ unsaved: false })),
  ).rejects.toThrow();
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  workbench.pageLocations.switchProject("other");
  await expect(editor.report(true)).rejects.toThrow();
  expect(unsaved(editor.placement.widgetId)).toBe(false);
});

test("replacement adapters can render before the previous frame disconnects", async () => {
  const { workbench, connect, unsaved } = setup();
  const editor = connect(0);
  await editor.report(true);
  const replacement = createWorkbenchWebviewHostCapabilities({
    workbench,
    placement: toPanelInstance(editor.placement),
    hostEvents: editor.hostEvents,
  });
  editor.hostEvents.unbind();
  editor.hostEvents.bind(() => undefined);
  await replacement["placement.setUnsavedChanges"]({ unsaved: true });
  expect(unsaved(editor.placement.widgetId)).toBe(true);
});

test("clearing or disconnecting a companion leaves the editor's report in place", async () => {
  const { connect, unsaved } = setup();
  const editor = connect(0);
  const companion = connect(0);
  await editor.report(true);
  await companion.report(true);
  await companion.report(false);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  await companion.report(true);
  companion.hostEvents.unbind();
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  await editor.report(false);
  expect(unsaved(editor.placement.widgetId)).toBe(false);
});

test.each(["device", "document"])("a %s change retires stale reports even after switching back", async (binding) => {
  const { w, openSide, side } = createResourceViewerFixture({ document: true });
  await openSide("a");
  const source = side();
  const bind = (id: string) =>
    w.layout.updateWidgetPlacement(source.instanceId, {
      resource: {
        ...source.resource!,
        ...(binding === "device" ? { device: { id, ownerId: "owner", name: id } } : { metadata: { document: id } }),
      },
    });
  const first = bind("first");
  const hostEvents = createHostEventPublisher();
  hostEvents.bind(() => undefined);
  const connect = () =>
    createWorkbenchWebviewHostCapabilities({ workbench: w, placement: toPanelInstance(first), hostEvents });
  const editor = connect();
  await editor["placement.setUnsavedChanges"]({ unsaved: true });
  expect(hasPlacementUnsavedChanges(w, first)).toBe(true);
  const second = bind("second");
  expect(hasPlacementUnsavedChanges(w, second)).toBe(false);
  await expect(
    Promise.resolve().then(() => connect()["placement.setUnsavedChanges"]({ unsaved: true })),
  ).rejects.toThrow();
  bind("first");
  expect(hasPlacementUnsavedChanges(w, first)).toBe(false);
  await expect(
    Promise.resolve().then(() => editor["placement.setUnsavedChanges"]({ unsaved: false })),
  ).rejects.toThrow();
  w.dispose();
});

test("an editor can finish saving while its page is inactive", async () => {
  const { w, openMain, other } = createResourceViewerFixture();
  await openMain("a");
  const source = w.pages.getContent()!;
  const placement = toPanelInstance(source);
  const hostEvents = getBridgeWebviewHostEventPublisher(w, placement);
  hostEvents.bind(() => undefined);
  const connect = () => createWorkbenchWebviewHostCapabilities({ workbench: w, placement, hostEvents });
  await connect()["placement.setUnsavedChanges"]({ unsaved: true });
  other();
  expect(hasPlacementUnsavedChanges(w, source)).toBe(true);
  await connect()["placement.setUnsavedChanges"]({ unsaved: false });
  await openMain("a");
  expect(hasPlacementUnsavedChanges(w, w.pages.getContent()!)).toBe(false);
  w.dispose();
});

test("an internal frame restart reuses the parent adapters", async () => {
  const { connect, unsaved } = setup();
  const editor = connect(0);
  await editor.report(true);
  editor.hostEvents.unbind();
  await expect(editor.report(false)).rejects.toThrow();
  editor.hostEvents.bind(() => undefined);
  await editor.report(true);
  expect(unsaved(editor.placement.widgetId)).toBe(true);
  await editor.report(false);
  expect(unsaved(editor.placement.widgetId)).toBe(false);
});
