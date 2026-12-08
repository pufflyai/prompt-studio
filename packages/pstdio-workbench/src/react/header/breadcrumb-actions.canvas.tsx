import { Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import {
  createWorkbench,
  resourceContextMenuPath,
  workbenchBreadcrumbLocationMenuPath,
} from "pstdio-dashboard/workbench-source/model/index.ts";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { WorkbenchStory } from "../../examples/workbench-story";

const boardPage = { kind: "page", extensionId: "preview", id: "board" } as const;
const ticketPage = { kind: "page", extensionId: "preview", id: "ticket" } as const;
const ticket = { type: "ticket", id: "PS-1", label: "PS-1 Fix header", extensionId: "preview" };
const createBreadcrumbWorkbench = (target: {
  page: typeof boardPage | typeof ticketPage;
  resource?: typeof ticket;
  contributed?: boolean;
  cleanupBoard?: boolean;
}) => {
  const workbench = createWorkbench({ defaultPage: boardPage });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.views.registerView({
    id: "body",
    title: "Body",
    body: { kind: "react", render: () => <Text p="md">Page body</Text> },
  });
  workbench.pages.registerPage({
    id: "board",
    ref: boardPage,
    title: target.cleanupBoard ? "Tickets" : "Board",
    path: "board",
    modeId: "project",
    main: target.cleanupBoard
      ? {
          kind: "view",
          view: { kind: "view", id: "body" },
          cardinality: "one",
          presentation: "page",
          tab: {
            getSnapshot: () => ({
              label: "Tickets",
              menu: [
                {
                  id: "tickets",
                  rows: [
                    {
                      id: "cleanup-board",
                      label: "Cleanup board",
                      icon: "sparkles",
                      action: { kind: "command", commandId: "cleanup-board" },
                    },
                  ],
                },
              ],
            }),
          },
        }
      : { kind: "panels", empty: { kind: "view", id: "body" } },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "ticket",
    parentId: "board",
    ref: ticketPage,
    path: "ticket",
    modeId: "project",
    resource: { kinds: [{ kind: "resource-kind", id: "ticket" }] },
    main: { kind: "panels", empty: { kind: "view", id: "body" } },
    slots: target.contributed
      ? [
          {
            id: "panel",
            region: "main",
            item: {
              kind: "binding",
              binding: {
                kinds: [{ kind: "resource-kind", id: "ticket" }],
                view: { kind: "view", id: "body" },
                cardinality: "one",
              },
            },
            tab: {
              getSnapshot: (instance) => ({
                label: instance.resource?.label,
                menu: [
                  {
                    id: "panel",
                    rows: [
                      {
                        id: "details",
                        label: "Panel details",
                        action: { kind: "command", commandId: "panel-details" },
                      },
                    ],
                  },
                ],
              }),
            },
          },
        ]
      : [],
  });
  // Resource actions also appear when the ticket is a tree row.
  workbench.commands.registerCommand(
    { id: "archive", label: "Archive", icon: "archive" },
    { execute: () => undefined },
  );
  workbench.layout.registerMenuItem(resourceContextMenuPath("ticket"), { commandId: "archive" });
  // Location actions appear only in the breadcrumb menu, on every page.
  workbench.commands.registerCommand(
    { id: "copy-link", label: "Copy link", icon: "link" },
    { execute: () => undefined },
  );
  workbench.layout.registerMenuItem(workbenchBreadcrumbLocationMenuPath, { commandId: "copy-link" });
  workbench.commands.registerCommand(
    { id: "cleanup-board", label: "Cleanup board", icon: "sparkles" },
    { execute: () => undefined },
  );
  workbench.pageLocations.setProject("preview");
  workbench.pageLocations.navigate({ kind: "page", ...target });
  if (target.contributed) workbench.pages.openSlot({ pageId: "ticket", slotId: "panel", resource: ticket });
  return workbench;
};
const meta = {
  title: "Product/Workbench/Header/Breadcrumb actions",
  component: WorkbenchStory,
  fullscreen: true,
  render: (args) => (
    <WorkbenchThemeProvider>
      <WorkbenchStory {...args} />
    </WorkbenchThemeProvider>
  ),
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ResourcePage: Story = {
  id: "pstdio-workbench-reference-core-api-breadcrumb-actions--resource-page",
  args: { workbench: createBreadcrumbWorkbench({ page: ticketPage, resource: ticket }) },
};
export const PlainPage: Story = {
  id: "pstdio-workbench-reference-core-api-breadcrumb-actions--plain-page",
  args: { workbench: createBreadcrumbWorkbench({ page: boardPage }) },
};
export const ContributedPanelActions: Story = {
  id: "pstdio-workbench-reference-core-api-breadcrumb-actions--contributed-panel-actions",
  args: { workbench: createBreadcrumbWorkbench({ page: ticketPage, resource: ticket, contributed: true }) },
};
export const PlannerCleanupBoard: Story = {
  args: { workbench: createBreadcrumbWorkbench({ page: boardPage, cleanupBoard: true }) },
  description: "Open the chevron beside Tickets to find Cleanup board in the page actions menu.",
};
