import { expect, test } from "bun:test";
import type { NavigationTarget, NavigationTargetViewer } from "@pstdio/sdk/extensions";
import { closeWorkbenchTab } from "../../model/controllers/composition/reopen-tab";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { executeWorkbenchExtensionCommandResponse } from "./workbench-extension-command";

for (const operation of ["switch", "replace"] as const) {
  for (const region of ["main", "side"] as const) {
    test(`command ${operation} applies its page hint only to captured Main (${region})`, async () => {
      const { w, openSide, side, other } = createResourceViewerFixture();
      const replacements: string[] = [];
      other();
      if (region === "side") await openSide("draft", "draft");
      const viewer = region === "main" ? w.pages.getContent()! : side();
      const originalSideId = region === "side" ? side().instanceId : undefined;
      const target: NavigationTargetViewer = {
        kind: "viewer",
        operation,
        from: viewer.resource,
        resource: viewerResource("created"),
        page: viewerPage("reader"),
      };
      await executeWorkbenchExtensionCommandResponse(
        {
          projectId: "project",
          workbench: w,
          executeCommand: () => ({ outcome: { ok: true, status: "success", navigationRequests: [target] } }),
        },
        "create",
        { placement: viewer.placementIdentity, onViewerReplace: (resource) => replacements.push(resource.id) },
      );
      if (region === "main") {
        expect(w.pages.store.getState().location?.page).toEqual(viewerPage("reader"));
        expect(w.pages.getContent()?.resource).toEqual(viewerResource("created"));
      } else {
        expect(w.pages.store.getState().location?.page).toEqual(viewerPage("other"));
        expect(side().resource).toEqual(viewerResource("created"));
        expect(side().instanceId).toBe(originalSideId!);
      }
      expect(replacements).toEqual(operation === "replace" ? ["created"] : []);
      expect(w.notifications.store.getState().notifications).toEqual({});
    });
  }
}

test("a late command result cannot change a Side viewer that already switched, or hijack Main", async () => {
  const { w, openSide, side, other } = createResourceViewerFixture();
  other();
  await openSide("draft", "draft");
  const viewer = side();
  const replacements: string[] = [];
  const receipts: string[] = [];
  let complete!: (value: unknown) => void;
  const pending = executeWorkbenchExtensionCommandResponse(
    {
      projectId: "project",
      workbench: w,
      executeCommand: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    },
    "create",
    {
      resource: viewer.resource,
      placement: viewer.placementIdentity,
      onViewerReplace: (resource) => replacements.push(resource.id),
      onReplacementResult: (resource) => receipts.push(resource.id),
    },
  );
  w.viewers.change(viewer.placementIdentity!, {
    operation: "switch",
    from: viewer.resource,
    resource: viewerResource("picked"),
  });
  complete({
    outcome: {
      ok: true,
      status: "success",
      navigationRequests: [
        {
          kind: "viewer",
          operation: "replace",
          from: viewer.resource,
          resource: viewerResource("created"),
          page: viewerPage("reader"),
        },
      ],
    },
  });
  await pending;
  expect(receipts).toEqual(["created"]);
  expect(replacements).toEqual([]);
  expect(side().resource?.id).toBe("picked");
  expect(w.pages.store.getState().location?.page).toEqual(viewerPage("other"));
});

test("a panel page hint cannot bypass its resource-kind binding or the expected from resource", async () => {
  const { w, openSide, side, other } = createResourceViewerFixture();
  other();
  await openSide("draft", "draft");
  const viewer = side();
  const replacements: string[] = [];
  for (const target of [
    { from: viewer.resource, resource: viewerResource("forbidden", "another-kind") },
    { from: viewerResource("wrong-source"), resource: viewerResource("created") },
  ]) {
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project",
        workbench: w,
        executeCommand: () => ({
          outcome: {
            ok: true,
            status: "success",
            navigationRequests: [
              {
                kind: "viewer",
                operation: "replace",
                page: viewerPage("reader"),
                ...target,
              },
            ],
          },
        }),
      },
      "create",
      { placement: viewer.placementIdentity, onViewerReplace: (resource) => replacements.push(resource.id) },
    );
    expect(replacements).toEqual([]);
    expect(side().resource).toEqual(viewer.resource);
    expect(w.pages.store.getState().location?.page).toEqual(viewerPage("other"));
  }
});

for (const closing of ["panel", "tab", "resource"] as const) {
  test(`a late command result ${closing === "resource" ? "opens" : "does not reopen"} the Side Panel after its ${closing} went away`, async () => {
    const { w, openSide, side, other } = createResourceViewerFixture();
    other();
    await openSide("draft", "draft");
    const open = side();
    const response = Promise.withResolvers<unknown>();
    const target: NavigationTarget = { kind: "panel", panel: viewerPanel, resource: viewerResource("late") };
    const pending = executeWorkbenchExtensionCommandResponse(
      { projectId: "project", workbench: w, executeCommand: () => response.promise },
      "open",
    );
    if (closing === "panel") w.shell.setRegionOpen("side", false);
    if (closing === "tab") closeWorkbenchTab(w, open.instanceId, open.placementIdentity);
    if (closing === "resource") w.closePlacement(open.placementIdentity!);
    expect(w.sidePanel.getMode()).toBe("closed");
    response.resolve({ outcome: { ok: true, status: "success", navigationRequests: [target] } });
    await pending;
    expect(w.sidePanel.getMode() === "closed").toBe(closing !== "resource");
    // A command that starts after the panel closed still opens it.
    await executeWorkbenchExtensionCommandResponse(
      {
        projectId: "project",
        workbench: w,
        executeCommand: () => ({ outcome: { ok: true, status: "success", navigationRequests: [target] } }),
      },
      "open",
    );
    expect(w.sidePanel.getMode()).not.toBe("closed");
    expect(side().resource).toEqual(viewerResource("late"));
  });
}
