import { expect, test } from "bun:test";
import { createWorkbench, resourceContextMenuPath } from "../model";
import { resolveMenuEntries } from "../shell/menus/menu-entries";
import { resolveResourceActionMenu } from "../shell/menus/resource-action-menu";
import { createWorkbenchResourceActions } from "../shell/menus/resource-actions";
import { viewActions } from "./view-actions";

test("inline children need no menu registration, act on the clicked resource, and disappear with the view", async () => {
  const workbench = createWorkbench();
  const calls: string[] = [];
  workbench.commands.registerCommand(
    { id: "owner.command.archive", label: "Archive" },
    {
      execute: (_, context) => {
        calls.push(context?.resource?.id ?? "none");
      },
    },
  );
  const command = { kind: "command" as const, id: "archive" };
  const view = workbench.views.registerView({
    id: "owner.view.editor",
    title: "Editor",
    body: { kind: "react", render: () => null },
    content: {
      extensionId: "owner",
      children: [
        { kind: "action", subject: "view", command, layout: ["icon", "label"] },
        { kind: "body" },
        {
          kind: "action",
          command,
          subject: { kind: "resource-kind", id: "ticket" },
          when: { metadata: { archived: false } },
          disabledWhen: { metadata: { locked: true } },
          layout: ["label", "icon"],
        },
      ],
    },
  });
  const resource = { extensionId: "owner", type: "ticket", id: "clicked", metadata: { archived: false } };
  expect(workbench.layout.listMenuItems(resourceContextMenuPath("ticket"))).toEqual([]);
  expect(workbench.viewMenus.listViewMenus()).toEqual([]);
  expect(createWorkbenchResourceActions(workbench, resource).map(({ commandId }) => commandId)).toEqual([
    "owner.command.archive",
  ]);
  expect(viewActions(workbench, { viewId: "owner.view.editor" })).toHaveLength(1);
  // A view shows its own actions as buttons. The resource's actions stay in the menu.
  expect(viewActions(workbench, { viewId: "owner.view.editor", resource })).toHaveLength(2);
  expect(viewActions(workbench, { viewId: "owner.view.editor", resource, buttons: true })).toHaveLength(1);
  expect(viewActions(workbench, { viewId: "owner.view.other", resource })).toEqual([]);
  expect(viewActions(workbench, { resource: { ...resource, extensionId: "other" } })).toEqual([]);
  expect(viewActions(workbench, { resource: { ...resource, metadata: { archived: true } } })).toEqual([]);
  const action = resolveMenuEntries(resolveResourceActionMenu(workbench, resource)!)[0];
  expect(action.actionLayout).toEqual(["label", "icon"]);
  await action.run?.();
  expect(calls).toEqual(["clicked"]);
  const locked = resolveResourceActionMenu(workbench, {
    ...resource,
    metadata: { ...resource.metadata, locked: true },
  })!;
  expect(resolveMenuEntries(locked)[0].run).toBeUndefined();
  view.dispose();
  expect(viewActions(workbench, { resource })).toEqual([]);
});

test("a command that several views compose for one resource is listed once", () => {
  const workbench = createWorkbench();
  const resource = { extensionId: "pstdio", type: "workspace", id: "one", metadata: { archived: true } };
  const action = (label: string, archived?: boolean) => ({
    kind: "action" as const,
    label,
    command: { kind: "command" as const, id: "rename" },
    subject: { kind: "resource-kind" as const, extensionId: "pstdio", id: "workspace" },
    layout: ["label"],
    ...(archived !== undefined && { when: { metadata: { archived } } }),
  });
  const register = (extensionId: string, name: string, children: ReturnType<typeof action>[]) =>
    workbench.views.registerView({
      id: `${extensionId}.view.${name}`,
      title: name,
      content: { extensionId, children: [...children, { kind: "body" }] },
      body: { kind: "react", render: () => null },
    });
  register("owner", "hidden", [action("Hidden", false)]);
  register("owner", "files", [action("Files")]);
  register("owner", "changes", [action("Changes"), action("Changes again")]);
  register("other", "files", [action("Other extension")]);
  const labels = (viewId?: string) => viewActions(workbench, { viewId, resource }).map((item) => item.label);
  expect(labels()).toEqual(["Other extension", "Changes"]);
  expect(labels("pstdio.view.session")).toEqual(["Other extension", "Changes"]);
  // A view keeps every action it declares and gains only what it lacks from other views.
  expect(labels("owner.view.files")).toEqual(["Other extension", "Files"]);
  expect(labels("owner.view.changes")).toEqual(["Other extension", "Changes", "Changes again"]);
});
