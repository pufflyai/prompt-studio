import { Box, Text } from "@chakra-ui/react";
import type { PageRef } from "@pstdio/sdk/extensions";
import {
  createWorkbench,
  type ResourceRef,
  resourceContextMenuPath,
  type TreeViewSection,
} from "pstdio-dashboard/workbench-source/model/index.ts";
import { useState } from "react";
import { WorkbenchStory } from "../../../examples/workbench-story";

export const createTreeResourceActionsWorkbench = (region: "sidenav" | "main") => {
  const page: PageRef = { extensionId: "preview", kind: "page", id: `tree-actions-${region}` };
  const ticketPage = { ...page, id: "ticket" };
  const workbench = createWorkbench({ defaultPage: page });
  const ticket: ResourceRef = { type: "ticket", id: "ticket", label: "Write notes" };
  const session: ResourceRef = { type: "session", id: "inactive-session", label: "Inactive session" };
  const workspace: ResourceRef = {
    type: "workspace",
    id: "workspace",
    label: "Review workspace",
  };
  workbench.modes.registerMode({ id: "tree-actions", label: "Tree actions", activate: () => undefined });
  workbench.commands.registerCommand(
    { id: "session.inspect", label: "Inspect session", icon: "MessageCircle" },
    {
      execute: (_args, context) =>
        workbench.notifications.show({ title: `Inspected ${context?.resource?.label}`, level: "success" }),
    },
  );
  workbench.commands.registerCommand(
    { id: "ticket.archive", label: "Archive ticket", icon: "Archive" },
    {
      execute: (_args, context) =>
        workbench.notifications.show({ title: `Archived ${context?.resource?.label}`, level: "success" }),
    },
  );
  workbench.commands.registerCommand(
    { id: "workspace.archive", label: "Archive workspace", icon: "Archive" },
    {
      execute: (_args, context) =>
        workbench.notifications.show({ title: `Archived ${context?.resource?.label}`, level: "success" }),
    },
  );
  workbench.commands.registerCommand(
    { id: "workspace.delete", label: "Delete workspace", icon: "Trash" },
    { execute: () => undefined, isEnabled: () => false },
  );
  for (const [kind, commandId] of [
    ["ticket", "ticket.archive"],
    ["session", "session.inspect"],
    ["workspace", "workspace.archive"],
    ["workspace", "workspace.delete"],
  ]) {
    workbench.layout.registerMenuItem(resourceContextMenuPath(kind), { commandId });
  }

  const sections: TreeViewSection[] = [
    {
      id: "resources",
      label: "Resources",
      canHide: true,
      nodes: [
        { id: "session", label: session.label!, icon: "MessageCircle", resource: session },
        {
          id: "ticket",
          label: ticket.label!,
          icon: "Component",
          resource: ticket,
          target: { kind: "page", page: ticketPage, resource: ticket },
        },
        {
          id: "file",
          label: "notes.md",
          icon: "FileText",
          tooltip: "docs/notes.md",
          contextMenuActions: [
            {
              id: "rename",
              label: "Rename",
              icon: "Pencil",
              args: { name: "notes.md" },
              params: { name: { type: "text", label: "File name", required: true } },
              submitLabel: "Save",
              run: (args) => {
                const name = (args as { name: string }).name;
                workbench.notifications.show({ title: `Renamed notes.md to ${name}`, level: "success" });
              },
            },
            { id: "delete", label: "Delete", icon: "Trash", run: () => undefined },
          ],
        },
        { id: "workspace", label: workspace.label!, icon: "GitBranch", resource: workspace },
        { id: "placeholder", label: "No sessions", disabled: true, rowVariant: "empty-state" },
      ],
    },
  ];
  workbench.views.registerView({
    id: "tree-resource-actions",
    title: "Resource tree",
    body: { kind: "tree", defaultExpandedSectionIds: ["resources"], getBody: () => sections, getChildren: () => [] },
  });
  workbench.views.registerView({
    id: "tree-actions-guide",
    title: "Tree actions",
    body: {
      kind: "react",
      render: () => (
        <Box p="md">
          <Text>
            Right-click a ticket, file, or workspace to see its actions. In the Sidenav, use Copy link on the ticket row
            to share its destination. Right-click the Sidenav background to customize the tree.
          </Text>
        </Box>
      ),
    },
  });
  workbench.pages.registerPage({
    id: "tree-actions",
    ref: page,
    title: "Tree actions",
    modeId: "tree-actions",
    path: `tree-actions-${region}`,
    main: {
      kind: "view",
      view: { kind: "view", id: region === "main" ? "tree-resource-actions" : "tree-actions-guide" },
      cardinality: "one",
    },
    slots: [],
  });
  workbench.pages.registerPage({
    id: ticketPage.id,
    ref: ticketPage,
    title: "Ticket",
    modeId: "tree-actions",
    path: "ticket",
    parentId: "tree-actions",
    resource: { kinds: [{ kind: "resource-kind", id: "ticket" }] },
    main: { kind: "view", view: { kind: "view", id: "tree-actions-guide" }, cardinality: "one" },
    slots: [],
  });
  if (region === "sidenav") {
    workbench.modePlacements.registerPlacement({
      id: "tree-resource-actions",
      ref: { extensionId: "preview", kind: "placement", id: "tree-resource-actions" },
      modeId: "tree-actions",
      item: { kind: "view", view: { kind: "view", id: "tree-resource-actions" }, presence: "fixed" },
      region: "sidenav",
    });
  }
  workbench.pageLocations.switchProject(`tree-resource-actions-${region}`);
  return workbench;
};

export const TreeResourceActionsStory = (props: { region: "sidenav" | "main" }) => {
  const { region } = props;
  const [workbench] = useState(() => createTreeResourceActionsWorkbench(region));
  return <WorkbenchStory workbench={workbench} />;
};
