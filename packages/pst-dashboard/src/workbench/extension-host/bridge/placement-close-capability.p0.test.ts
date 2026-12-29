import { expect, test } from "bun:test";
import { createHostCapabilityGate } from "pst-extensions/bridge/contract";
import { createWorkbench } from "../../model";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { createWorkbenchWebviewHostCapabilities } from "./webview-host-capabilities";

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
  const calling = workbench.layout.getLayout().regions.side.widgets[0]!;
  const capabilities = createWorkbenchWebviewHostCapabilities({ workbench, placement: toPanelInstance(calling) });
  return { workbench, capabilities };
};

test("a declared close capability closes only its calling placement and preserves the route", async () => {
  const { workbench, capabilities } = setup();
  const location = workbench.pages.store.getState().location;
  const gate = createHostCapabilityGate({ capabilities, declaredCapabilities: ["placement.close"] });
  await gate.call({ method: "placement.close" });
  expect(workbench.layout.getLayout().regions.side.widgets.map((item) => item.placementIdentity)).toEqual([
    { kind: "mode", modeId: "review", placementId: "inspector", instanceKey: "default" },
  ]);
  expect(workbench.pages.store.getState().location).toEqual(location);
});

test("close requires a declaration and rejects a caller-supplied placement identity", async () => {
  const { workbench, capabilities } = setup();
  const before = workbench.pages.store.getState();
  const undeclared = createHostCapabilityGate({ capabilities });
  await expect(undeclared.call({ method: "placement.close" })).rejects.toThrow("did not declare");
  const declared = createHostCapabilityGate({ capabilities, declaredCapabilities: ["placement.close"] });
  await expect(
    declared.call({ method: "placement.close", params: { placementId: "inspector" } }),
  ).rejects.toMatchObject({ code: "invalid_params" });
  expect(workbench.pages.store.getState()).toBe(before);
});

test("an extension may close its own host overlay even when user chrome is nonclosable", async () => {
  const workbench = createWorkbench();
  workbench.views.registerView({ id: "setup", title: "Setup", body: { kind: "react", render: () => null } });
  workbench.overlays.registerOverlay({ id: "setup", viewId: "setup", closable: false });
  workbench.overlays.openOverlay("setup");
  const calling = workbench.layout.getLayout().regions.overlay.widgets[0]!;
  const capabilities = createWorkbenchWebviewHostCapabilities({ workbench, placement: toPanelInstance(calling) });
  const gate = createHostCapabilityGate({ capabilities, declaredCapabilities: ["placement.close"] });
  await gate.call({ method: "placement.close" });
  expect(workbench.layout.getLayout().regions.overlay.widgets).toEqual([]);
});

test("closed overlay clients cannot close, navigate or execute against a reopened singleton", async () => {
  const workbench = createWorkbench();
  workbench.pageLocations.setProject("project");
  workbench.views.registerView({ id: "form", title: "Form", body: { kind: "react", render: () => null } });
  workbench.overlays.registerOverlay({ id: "form", viewId: "form" });
  const first = workbench.overlays.openOverlay("form");
  const capabilities = createWorkbenchWebviewHostCapabilities({
    workbench,
    projectId: "project",
    placement: toPanelInstance(workbench.layout.getLayout().regions.overlay.widgets[0]!),
  });
  workbench.layout.closePanel(first);
  const next = workbench.overlays.openOverlay("form");
  for (const call of [
    () => capabilities["placement.close"]({}),
    () => capabilities["commands.execute"]({ commandId: "anything" }),
    () => capabilities["navigation.open"]({ target: { kind: "href", href: "https://example.com/" } }),
  ])
    await expect(Promise.resolve().then(call)).rejects.toThrow("no longer open");
  expect(workbench.layout.getLayout().regions.overlay.widgets[0]?.widgetId).toBe(next);
});
