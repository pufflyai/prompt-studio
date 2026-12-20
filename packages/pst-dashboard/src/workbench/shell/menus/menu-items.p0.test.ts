import { describe, expect, test } from "bun:test";
import { createWorkbench, type MenuPath, workbenchRegionTabLeadingMenuPath } from "../../model";
import { listWorkbenchMenuItems, listWorkbenchMenuItemsFromState } from "./menu-items";

const menuPath = ["workbench", "top", "actions"] as const satisfies MenuPath;
describe("listWorkbenchMenuItems", () => {
  test("uses shared availability and explanations for a header's explicit resource", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "rename", label: "Rename" },
      {
        execute() {},
        isVisible: (_args, context) => context?.resource?.id === "b",
        isEnabled: (_args, context) => context?.resource?.id === "b",
      },
    );
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "rename",
      disabledWhen: 'workbench.resource.metadata.writable == "false"',
      disabledReason: "Read-only.",
    });
    expect(
      listWorkbenchMenuItems(workbench, menuPath, {
        resource: { type: "note", id: "b", metadata: { writable: false } },
      }),
    ).toMatchObject([{ label: "Rename", disabled: true, description: "Read-only." }]);
  });
  test("resolves workbench region tab leading actions", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "workbench.terminal.open", label: "Open terminal", icon: "Plus" },
      { execute: () => undefined },
    );
    workbench.layout.registerMenuItem(workbenchRegionTabLeadingMenuPath("secondary"), {
      commandId: "workbench.terminal.open",
      label: "New terminal",
      icon: "Plus",
    });
    expect(listWorkbenchMenuItems(workbench, workbenchRegionTabLeadingMenuPath("secondary"))).toEqual([
      expect.objectContaining({
        commandId: "workbench.terminal.open",
        icon: "Plus",
        label: "New terminal",
      }),
    ]);
  });
  test("resolves visible menu actions into command-backed header items", () => {
    const workbench = createWorkbench();
    workbench.context.set("project.open", true);
    workbench.commands.registerCommand(
      { id: "project.download", label: "Download", icon: "Download" },
      { execute: () => undefined },
    );
    workbench.commands.registerCommand(
      { id: "project.hidden", label: "Hidden" },
      { execute: () => undefined, isVisible: () => false },
    );
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "project.download",
      group: "primary",
      when: "project.open",
    });
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "project.hidden",
      when: "project.open",
    });
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "project.download",
      label: "Closed project action",
      when: "!project.open",
    });
    expect(listWorkbenchMenuItems(workbench, menuPath)).toEqual([
      {
        id: workbench.layout.listMenuItems(menuPath)[0].id,
        commandId: "project.download",
        label: "Download",
        icon: "Download",
        group: "primary",
        args: undefined,
        disabled: false,
      },
    ]);
  });
  test("marks disabled commands without dropping them", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "project.download", label: "Download" },
      { execute: () => undefined, isEnabled: () => false },
    );
    workbench.layout.registerMenuItem(menuPath, { commandId: "project.download" });
    expect(listWorkbenchMenuItems(workbench, menuPath)[0]).toMatchObject({
      commandId: "project.download",
      disabled: true,
    });
  });
  test("keeps a contextual overflow trigger label with the menu action", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "sessions.archive", label: "Archive session" },
      { execute: () => undefined },
    );
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "sessions.archive",
      group: "overflow",
      overflowLabel: "Session actions",
    });
    expect(listWorkbenchMenuItems(workbench, menuPath)[0]).toMatchObject({
      commandId: "sessions.archive",
      overflowLabel: "Session actions",
    });
  });
  test("keeps read-only metadata on menu actions", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "app.info", label: "Prompt Studio", description: "v1.2.3" },
      { execute: () => undefined },
    );
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "app.info",
      description: "v1.2.3",
      iconSrc: "/logo.svg",
      readOnly: true,
    });
    expect(listWorkbenchMenuItems(workbench, menuPath)[0]).toMatchObject({
      commandId: "app.info",
      description: "v1.2.3",
      iconSrc: "/logo.svg",
      readOnly: true,
      disabled: true,
    });
  });
  test("resolves from explicit store snapshots for reactive header rendering", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand(
      { id: "sessions.archive", label: "Archive session" },
      { execute: () => undefined },
    );
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "sessions.archive",
      group: "overflow",
      overflowLabel: "Session actions",
      when: "sessionId",
    });
    expect(
      listWorkbenchMenuItemsFromState(
        {
          itemsByPath: workbench.layout.menuStore.getState().itemsByPath,
          commands: workbench.commands.store.getState().commands,
          contextValues: {},
        },
        menuPath,
      ),
    ).toEqual([]);
    expect(
      listWorkbenchMenuItemsFromState(
        {
          itemsByPath: workbench.layout.menuStore.getState().itemsByPath,
          commands: workbench.commands.store.getState().commands,
          contextValues: { sessionId: "session-1" },
        },
        menuPath,
      )[0],
    ).toMatchObject({
      commandId: "sessions.archive",
      overflowLabel: "Session actions",
    });
  });
  test("uses explicit resource context before ambient resource context", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand({ id: "tickets.run", label: "Run ticket" }, { execute: () => undefined });
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "tickets.run",
      when: 'workbench.resource.type == "ticket"',
    });
    expect(
      listWorkbenchMenuItemsFromState(
        {
          itemsByPath: workbench.layout.menuStore.getState().itemsByPath,
          commands: workbench.commands.store.getState().commands,
          contextValues: { "workbench.resource.type": "workspace" },
        },
        menuPath,
        {
          resource: {
            type: "ticket",
            id: "PS-1",
          },
        },
      ).map((item) => item.label),
    ).toEqual(["Run ticket"]);
  });
  test("clears ambient resource context when an explicit resource context is provided", () => {
    const workbench = createWorkbench();
    workbench.commands.registerCommand({ id: "tickets.run", label: "Run ticket" }, { execute: () => undefined });
    workbench.layout.registerMenuItem(menuPath, {
      commandId: "tickets.run",
      when: 'workbench.resource.type == "ticket" || workbench.resource.metadata.status == "ready"',
    });
    const state = {
      itemsByPath: workbench.layout.menuStore.getState().itemsByPath,
      commands: workbench.commands.store.getState().commands,
      contextValues: {
        "workbench.resource.type": "ticket",
        "workbench.resource.metadata.status": "ready",
      },
    };
    expect(listWorkbenchMenuItemsFromState(state, menuPath).map((item) => item.label)).toEqual(["Run ticket"]);
    expect(listWorkbenchMenuItemsFromState(state, menuPath, { resource: undefined })).toEqual([]);
    expect(
      listWorkbenchMenuItemsFromState(state, menuPath, {
        resource: {
          type: "workspace",
          id: "workspace-1",
        },
      }),
    ).toEqual([]);
  });
});
