import { expect, test } from "bun:test";
import { createHostEventPublisher } from "pst-extensions/bridge/host";
import { createWorkbenchWebviewHostCapabilities } from "../../extension-host/bridge/webview-host-capabilities";
import { createWorkbench } from "../../model";
import {
  createResourceViewerFixture,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { createResourceActionSource } from "./resource-action-source";

test("native action snapshots follow guest registration, completion, and disconnect", async () => {
  const f = createResourceViewerFixture();
  await f.openMain("x");
  const placement = toPanelInstance(f.w.pages.getContent()!);
  const events = createHostEventPublisher();
  const messages: unknown[] = [];
  events.bind((message) => messages.push(message.payload));
  const capabilities = createWorkbenchWebviewHostCapabilities({
    workbench: f.w,
    placement,
    extensionId: "example.readers",
    projectId: "project",
    hostEvents: events,
  });
  const source = createResourceActionSource(f.w, viewerResource("x"), {
    projectId: "project",
    placement: placement.placementIdentity,
  });
  expect(source.getSnapshot()).toEqual([]);
  let changes = 0;
  const stop = source.subscribe(() => {
    changes++;
  });
  try {
    await capabilities["resources.actions.register"]({
      operation: "register",
      registrationId: crypto.randomUUID(),
      resource: viewerResource("x"),
      label: "Export SVG",
    });
    await capabilities["resources.actions.register"]({
      operation: "register",
      registrationId: crypto.randomUUID(),
      resource: viewerResource("x"),
      label: "Inspect source",
    });
    const labels = () => source.getSnapshot().map((action) => action.label);
    expect(changes).toBeGreaterThan(0);
    expect(labels()).toEqual(["Export SVG", "Inspect source"]);
    source.getSnapshot()[0].onClick?.();
    const event = messages.at(-1) as { type: string; requestId: string };
    expect(event.type).toBe("execute");

    // Observe the busy action after a context change while the guest is still running.
    f.w.context.set("workbench.resource.type", "viewer");
    expect(labels()).toEqual(["Export SVG", "Inspect source"]);
    expect(source.getSnapshot()[0].isDisabled).toBe(true);
    const changesDuringAction = changes;
    await capabilities["resources.actions.register"]({ operation: "complete", requestId: event.requestId });
    expect(labels()).toEqual(["Export SVG", "Inspect source"]);
    expect(source.getSnapshot()[0].isDisabled).toBe(false);
    expect(changes).toBeGreaterThan(changesDuringAction);

    events.unbind();
    expect(source.getSnapshot()).toEqual([]);
  } finally {
    stop();
    events.unbind();
  }
});

test("an action bar lists the actions that views compose for the resource, until the view is removed", () => {
  const workbench = createWorkbench();
  workbench.commands.registerCommand({ id: "owner.command.archive", label: "Archive" }, { execute() {} });
  const view = workbench.views.registerView({
    id: "owner.view.ticket",
    title: "Ticket",
    content: {
      extensionId: "owner",
      children: [
        {
          kind: "action",
          command: { kind: "command", id: "archive" },
          subject: { kind: "resource-kind", id: "ticket" },
          layout: ["label"],
        },
        { kind: "body" },
      ],
    },
    body: { kind: "react", render: () => null },
  });
  const source = createResourceActionSource(workbench, { extensionId: "owner", type: "ticket", id: "one" }, {});
  expect(source.getSnapshot().map((action) => action.label)).toEqual(["Archive"]);
  view.dispose();
  expect(source.getSnapshot()).toEqual([]);
});

test("a resource lists its kind's actions until the extension that declares them is removed", () => {
  const workbench = createWorkbench();
  workbench.commands.registerCommand({ id: "owner.command.archive", label: "Archive" }, { execute() {} });
  const ticket = { extensionId: "owner", type: "ticket", id: "one", metadata: { archived: false } };
  const source = createResourceActionSource(workbench, ticket, {});
  expect(source.getSnapshot()).toEqual([]);
  let changes = 0;
  const stop = source.subscribe(() => changes++);
  const action = {
    extensionId: "owner",
    command: { kind: "command" as const, extensionId: "owner", id: "archive" },
    resource: { kind: "resource-kind" as const, extensionId: "owner", id: "ticket" },
  };
  const actions = workbench.resources.registerActions([
    { ...action, id: "archive", when: { metadata: { archived: false } } },
    { ...action, id: "restore", label: "Restore", when: { metadata: { archived: true } } },
    { ...action, id: "other", label: "Other", resource: { ...action.resource, id: "note" } },
  ]);
  expect(changes).toBe(1);
  expect(source.getSnapshot().map(({ label }) => label)).toEqual(["Archive"]);
  actions.dispose();
  expect(source.getSnapshot()).toEqual([]);
  stop();
});
