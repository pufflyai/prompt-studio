import { expect, jest, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { ScopedDialog as Dialog, ScopedPopover as Popover } from "@pstdio/ui";
import type { ReactNode } from "react";
import { act, create } from "react-test-renderer";
import { createWorkbench, type WorkbenchCore } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { WorkbenchConnectionProvider } from "../../renderers/workbench-connection-provider";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { useWorkbenchLayoutFlags } from "../workbench/use-workbench-layout-flags";
import { OperationRecoveryItem } from "./operation-recovery";
import { systemActivityItemId, useSystemActivityStatusItem } from "./system-errors";

const recoverChangesCommandId = "workbench.system-activity.recover-changes";

const recoveryDialogTree = (workbench: WorkbenchCore, root: Document) => {
  const [opened] = workbench.layout.getLayout().regions.overlay.widgets;
  const view = opened?.viewId && workbench.views.getView(opened.viewId);
  if (!view || view.body.kind !== "react") throw new Error("Recover changes has no details view");
  const content = view.body.render({
    workbench,
    panel: { id: view.id, title: view.title, region: "overlay", rendererId: view.id },
    instance: { instanceId: opened.widgetId, panelId: view.id, closable: true },
    refresh: () => {},
  }) as ReactNode;
  return create(
    <EnvironmentProvider value={root}>
      <WorkbenchThemeProvider>
        <Dialog.Root>{content}</Dialog.Root>
      </WorkbenchThemeProvider>
    </EnvironmentProvider>,
  );
};

test("System activity reports a sustained connection loss and clears on recovery", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const workbench = createWorkbench();
  const Status = () => {
    useSystemActivityStatusItem(workbench, true);
    return null;
  };
  const content = (connected: boolean) => (
    <WorkbenchConnectionProvider connected={connected}>
      <Status />
    </WorkbenchConnectionProvider>
  );
  let tree: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      tree = create(content(false));
    });
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(workbench.statusBar.getItem(systemActivityItemId)?.popoverViewId).toBeDefined();
    expect(workbench.notifications.listNotifications()).toMatchObject([
      { level: "warning", title: "Workbench connection lost" },
    ]);
    await act(async () => tree!.update(content(true)));
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
  } finally {
    await act(async () => tree?.unmount());
    await workbench.dispose();
    jest.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("system notices appear only while needed and keep the person's widget alignment", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const Status = () => {
    useSystemActivityStatusItem(workbench, true);
    return null;
  };
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Status />);
  });
  try {
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    await act(async () => {
      workbench.notifications.show({ id: "inline", level: "error", title: "Save failed", inlineTarget: "editor" });
    });
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    await act(async () => {
      workbench.notifications.show({ id: "update", level: "info", title: "Update ready" });
    });
    expect(workbench.statusBar.getItem(systemActivityItemId)?.popoverViewId).toBeDefined();
    await act(async () => {
      workbench.statusBar.moveItem(systemActivityItemId, "trailing");
    });
    await act(async () => {
      workbench.notifications.dismiss("update");
    });
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    await act(async () => {
      workbench.notifications.show({ id: "connection", level: "error", title: "Connection failed" });
    });
    expect(workbench.statusBar.getItem(systemActivityItemId)?.slot).toBe("trailing");
  } finally {
    await act(async () => {
      tree!.unmount();
    });
    workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("dismissed recovery remains reachable only in the owning account", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const queries = createScopedQueryClient({ runtimeId: "desktop", accountId: "person", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  const operations = getWorkbenchOperations(queries);
  const Status = () => {
    useSystemActivityStatusItem(workbench, true);
    return null;
  };
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Status />);
  });
  try {
    await act(async () => {
      const attempt = operations.submit({
        domain: "settings",
        subjects: ["installation"],
        title: "Change settings",
        draft: true,
        write: () => {
          throw new Error("Change rejected");
        },
        classify: () => "rejected",
      });
      await expect(attempt.result).rejects.toThrow("Change rejected");
      operations.dismiss(attempt.id);
    });
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeDefined();
    await act(async () => queries.setAuthority({ accountId: "other" }));
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeUndefined();
    await act(async () => queries.setAuthority({ accountId: "person" }));
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeDefined();
  } finally {
    await act(async () => {
      tree!.unmount();
    });
    await workbench.dispose();
    queries.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("clears failed upgrade alerts while keeping their recovery details available", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const previousFrame = globalThis.requestAnimationFrame;
  const previousCancelFrame = globalThis.cancelAnimationFrame;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  const operations = getWorkbenchOperations(queries);
  const Status = () => <span>{useSystemActivityStatusItem(workbench, true)}</span>;
  const root = Object.assign(new EventTarget(), {
    nodeType: 9,
    getElementById: () => null,
    defaultView: {},
  }) as unknown as Document;
  let tree: ReturnType<typeof create> | undefined;
  let details: ReturnType<typeof create> | undefined;
  let review: ReturnType<typeof create> | undefined;
  try {
    workbench.pageLocations.setProject("project");
    const failUpgrade = (projectId: string, extension: string) =>
      operations.submit({
        projectId,
        domain: "extension.inventory",
        subjects: [projectId, extension],
        title: `Upgrade ${extension}`,
        draft: { extension },
        write: async () => {
          throw new Error("Registry unavailable");
        },
        classify: () => "rejected",
      });
    await expect(failUpgrade("project", "Notes").result).rejects.toThrow("Registry unavailable");
    await expect(failUpgrade("project", "Planner").result).rejects.toThrow("Registry unavailable");
    await expect(failUpgrade("other-project", "Notes").result).rejects.toThrow("Registry unavailable");
    await act(async () => {
      tree = create(<Status />);
    });
    const id = workbench.statusBar.getItem(systemActivityItemId)?.popoverViewId;
    const view = id && workbench.views.getView(id);
    if (!view || view.body.kind !== "react") throw new Error("System activity has no details view");
    const content = view.body.render({
      workbench,
      panel: { id: view.id, title: view.title, region: "main", rendererId: view.id },
      instance: { instanceId: view.id, panelId: view.id, closable: false },
      refresh: () => {},
    }) as ReactNode;
    await act(async () => {
      details = create(
        <EnvironmentProvider value={root}>
          <WorkbenchThemeProvider>
            <Popover.Root>{content}</Popover.Root>
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    const dismissAll = () =>
      details!.root.findAllByType("button").find((button) => button.children.includes("Dismiss all"))!;
    const alerts = () => details!.root.findAll((node) => node.type === "div" && node.props.role === "alert");
    expect(alerts()).toHaveLength(2);
    const recoveryActions = alerts().map((alert) =>
      alert.findAllByType("button").filter((button) => button.children.some((child) => typeof child === "string")),
    );
    expect(recoveryActions.map((actions) => actions.flatMap((button) => button.children))).toEqual([
      ["Review change"],
      ["Review change"],
    ]);
    const reviewIds = recoveryActions.flat().flatMap(({ props }) => (props.id ? [props.id] : []));
    expect(new Set(reviewIds).size).toBe(reviewIds.length);
    expect(dismissAll().props.disabled).toBeFalsy();
    await act(async () => dismissAll().props.onClick());

    expect(alerts()).toHaveLength(0);
    expect(tree!.root.findByType("span").children).toEqual([]);
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeDefined();
    expect(operations.getSnapshot().recovery).toMatchObject([
      { projectId: "project", dismissed: true, draft: { extension: "Notes" } },
      { projectId: "project", dismissed: true, draft: { extension: "Planner" } },
      { projectId: "other-project", dismissed: false },
    ]);
    await act(async () => {
      await workbench.commands.executeCommand(recoverChangesCommandId);
    });
    const overlays = () => workbench.layout.getLayout().regions.overlay.widgets;
    const [opened] = overlays();
    await act(async () => {
      review = recoveryDialogTree(workbench, root);
    });
    const discardButtons = () =>
      review!.root.findAllByType("button").filter((button) => button.children.includes("Discard draft"));
    expect(discardButtons()).toHaveLength(2);
    await act(async () => discardButtons()[0]!.props.onClick());
    expect(discardButtons()).toHaveLength(1);
    expect(overlays()[0]?.widgetId).toBe(opened.widgetId);
  } finally {
    await act(async () => review?.unmount());
    await act(async () => details?.unmount());
    await act(async () => tree?.unmount());
    await workbench.dispose();
    queries.dispose();
    globalThis.requestAnimationFrame = previousFrame;
    globalThis.cancelAnimationFrame = previousCancelFrame;
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("review stays open when confirming a change is inconclusive", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const previousFrame = globalThis.requestAnimationFrame;
  const previousCancelFrame = globalThis.cancelAnimationFrame;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  const operations = getWorkbenchOperations(queries);
  const reply = Promise.withResolvers<{ status: "unknown" }>();
  const Status = () => {
    useSystemActivityStatusItem(workbench, true);
    return null;
  };
  const root = Object.assign(new EventTarget(), {
    nodeType: 9,
    getElementById: () => null,
    defaultView: {},
  }) as unknown as Document;
  let tree: ReturnType<typeof create> | undefined;
  let review: ReturnType<typeof create> | undefined;
  try {
    const change = operations.submit({
      domain: "settings",
      subjects: ["installation"],
      title: "Change settings",
      draft: "Saved input",
      write: () => {
        throw new Error("Reply lost");
      },
      check: () => reply.promise,
    });
    await expect(change.result).rejects.toThrow("Reply lost");
    await act(async () => {
      tree = create(<Status />);
    });
    await act(async () => {
      await workbench.commands.executeCommand(recoverChangesCommandId, change.id);
    });
    const overlays = () => workbench.layout.getLayout().regions.overlay.widgets;
    const [opened] = overlays();
    expect(opened?.title).toBe("Recover changes");
    await act(async () => {
      review = recoveryDialogTree(workbench, root);
    });
    const check = () => review!.root.findAllByType("button").find((button) => button.children.includes("Check again"));
    await act(async () => check()!.props.onClick());
    expect(operations.getSnapshot().recovery).toHaveLength(0);
    expect(overlays()[0]?.widgetId).toBe(opened.widgetId);
    expect(
      review!.root
        .findAllByProps({ role: "status" })
        .some((status) => status.findAllByType("p").some((text) => text.children.includes("Checking the result…"))),
    ).toBe(true);
    await act(async () => reply.resolve({ status: "unknown" }));
    expect(overlays()[0]?.widgetId).toBe(opened.widgetId);
    expect(operations.getSnapshot().recovery[0]).toMatchObject({ draft: "Saved input", canCheck: true });
    expect(check()).toBeDefined();
  } finally {
    reply.resolve({ status: "unknown" });
    await act(async () => review?.unmount());
    await act(async () => tree?.unmount());
    await workbench.dispose();
    queries.dispose();
    globalThis.requestAnimationFrame = previousFrame;
    globalThis.cancelAnimationFrame = previousCancelFrame;
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("live recovery follows the selected project and unavailable project recovery stays reachable", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const queries = createScopedQueryClient({ runtimeId: "desktop", accountId: "person", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  workbench.pageLocations.setProject("original");
  const operations = getWorkbenchOperations(queries);
  const Status = () => <span>{useSystemActivityStatusItem(workbench, true)}</span>;
  let tree: ReturnType<typeof create> | undefined;
  let item: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      tree = create(<Status />);
      const attempt = operations.submit({
        projectId: "original",
        domain: "links",
        subjects: ["original-resource"],
        title: "Link resources",
        draft: "Original relationship",
        write: async () => {
          throw new Error("Reply lost");
        },
      });
      await expect(attempt.result).rejects.toThrow("Reply lost");
    });
    expect(tree!.root.findByType("span").children).toEqual(["System errors: Link resources"]);
    await act(async () => workbench.pageLocations.setProject("different"));
    expect(tree!.root.findByType("span").children).toEqual([]);
    await act(async () => workbench.pageLocations.setProject("original"));
    await act(async () => operations.discard(operations.getSnapshot().recovery[0]!.id));
    expect(operations.getSnapshot().pending).toHaveLength(1);
    await act(async () => workbench.pageLocations.setProject("different"));
    await act(async () => queries.setAuthority({ accountId: "other" }));
    await act(async () => queries.setAuthority({ accountId: "person" }));
    expect(tree!.root.findByType("span").children).toEqual([]);
    await act(async () => {
      queries.clearScope({ projectId: "original" });
      operations.updateRetiredProjectAvailability(() => false);
    });
    expect(tree!.root.findByType("span").children).toEqual([]);
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeDefined();
    await act(async () => queries.setAuthority({ accountId: "other" }));
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeUndefined();
    await act(async () => {
      queries.setAuthority({ accountId: "person" });
      operations.updateRetiredProjectAvailability(() => false);
    });
    const entry = operations.getSnapshot().recovery[0]!;
    const root = Object.assign(new EventTarget(), {
      nodeType: 9,
      getElementById: () => null,
      defaultView: {},
    }) as unknown as Document;
    await act(async () => {
      item = create(
        <EnvironmentProvider value={root}>
          <WorkbenchThemeProvider>
            <OperationRecoveryItem entry={entry} workbench={workbench} />
          </WorkbenchThemeProvider>
        </EnvironmentProvider>,
      );
    });
    const clear = item!.root.findAllByType("button").find((button) => button.children.includes("Clear"));
    expect(clear).toBeDefined();
    await act(async () => clear!.props.onClick());
    expect(operations.getSnapshot().recovery).toEqual([]);
    expect(tree!.root.findByType("span").children).toEqual([]);
    expect(workbench.commands.getCommand(recoverChangesCommandId)).toBeUndefined();
  } finally {
    await act(async () => item?.unmount());
    await act(async () => tree?.unmount());
    await workbench.dispose();
    queries.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("dismissed progress stays hidden while running and a subsequent failure appears", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const workbench = createWorkbench({ queries });
  workbench.pageLocations.setProject("project");
  const operations = getWorkbenchOperations(queries);
  let flags: ReturnType<typeof useWorkbenchLayoutFlags> | undefined;
  const Status = () => {
    flags = useWorkbenchLayoutFlags(workbench);
    return <span>{useSystemActivityStatusItem(workbench, true)}</span>;
  };
  let tree: ReturnType<typeof create>;
  const quiet = Promise.withResolvers<void>();
  const publication = Promise.withResolvers<void>();
  try {
    await act(async () => {
      tree = create(<Status />);
    });
    await act(async () => {
      void operations.submit({
        domain: "fixture",
        projectId: "project",
        subjects: ["file"],
        title: "Save file",
        write: () => quiet.promise,
      }).result;
    });
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    let attempt!: ReturnType<typeof operations.submit<void>>;
    await act(async () => {
      attempt = operations.submit({
        domain: "fixture",
        projectId: "project",
        subjects: ["artifact"],
        title: "Publish artifact",
        showPending: true,
        write: () => publication.promise,
      });
    });
    expect(flags?.hasDockedStatusBar).toBe(true);
    expect(tree!.root.findByType("span").children).toEqual(["System activity: Publish artifact"]);
    expect(workbench.statusBar.getItem(systemActivityItemId)?.popoverViewId).toBeDefined();
    await act(async () => operations.dismissProgress(attempt.id));
    expect(workbench.statusBar.listVisibleItems()).toHaveLength(0);
    expect(flags?.hasStatusContent).toBe(false);
    expect(operations.getSnapshot().pending.find((entry) => entry.id === attempt.id)?.status).toBe("writing");
    await act(async () => {
      publication.reject(new Error("Publication failed"));
      await expect(attempt.result).rejects.toThrow("Publication failed");
    });
    expect(tree!.root.findByType("span").children).toEqual(["System errors: Publish artifact"]);
  } finally {
    await act(async () => {
      publication.resolve();
      quiet.resolve();
      tree!.unmount();
    });
    await workbench.dispose();
    queries.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
