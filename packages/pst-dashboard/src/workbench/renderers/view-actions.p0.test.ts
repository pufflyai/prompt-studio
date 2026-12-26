import { expect, test } from "bun:test";
import { createWorkbench, resourceContextMenuPath } from "../model";
import { resolveMenuEntries } from "../shell/menus/menu-entries";
import { resolveResourceActionMenu } from "../shell/menus/resource-action-menu";
import { createWorkbenchResourceActions } from "../shell/menus/resource-actions";
import { viewActions } from "./view-actions";

test("inline children stay out of chrome, act on the clicked resource, and disappear with the view", async () => {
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
  expect(createWorkbenchResourceActions(workbench, resource)).toEqual([]);
  expect(viewActions(workbench, { viewId: "owner.view.editor" })).toHaveLength(1);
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
