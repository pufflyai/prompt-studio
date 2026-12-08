import { Box, Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import { WorkbenchBreadcrumbView } from "pstdio-dashboard/workbench-source/shell/breadcrumb/breadcrumb-view.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { useState } from "react";

const DocumentBreadcrumb = () => {
  const [width, setWidth] = useState<"full" | "60" | "24" | "16">("full");
  const [workbench] = useState(() => {
    const w = createWorkbench();
    const ref = (id: string) => ({ kind: "page" as const, extensionId: "story", id });
    const ticket = { type: "ticket", id: "one", label: "PS-1 Annual planning", icon: "file-text" };
    const document = { ...ticket, metadata: { document: "brief" } };
    w.modes.registerMode({ id: "project", activate() {} });
    w.resources.registerKind({ kind: "ticket", label: "Ticket" });
    w.views.registerView({ id: "editor", title: "Editor", body: { kind: "react", render: () => null } });
    w.commands.registerCommand({ id: "edit-document", label: "Document controls" }, { execute() {} });
    w.pages.registerPage({
      id: "tickets",
      ref: ref("tickets"),
      title: "Tickets",
      path: "tickets",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "editor" }, cardinality: "one" },
      slots: [],
    });
    for (const id of ["ticket", "document"]) {
      w.pages.registerPage({
        id,
        ref: ref(id),
        title: id === "document" ? "Quarterly planning brief" : "Ticket",
        path: id,
        modeId: "project",
        parentId: id === "document" ? "ticket" : "tickets",
        resource: { kinds: [{ kind: "resource-kind", id: "ticket" }] },
        ...(id === "document" ? { document: { metadataKey: "document" } } : {}),
        main: {
          kind: "view",
          view: { kind: "view", id: "editor" },
          cardinality: "one",
          tab: {
            getSnapshot: () => ({
              menu: [
                {
                  id: "document",
                  rows: [
                    {
                      id: "controls",
                      label: "Document controls",
                      action: { kind: "command", commandId: "edit-document" },
                    },
                  ],
                },
              ],
            }),
          },
        },
        slots: [],
      });
    }
    w.pageLocations.setProject("story");
    w.pageLocations.navigate({
      kind: "page",
      page: ref("document"),
      resource: document,
      parent: { kind: "page", page: ref("ticket"), resource: ticket },
    });
    return w;
  });
  return (
    <WorkbenchThemeProvider>
      <Stack align="start">
        <Stack direction="row" flexWrap="wrap">
          <Button size="xs" variant="outline" onClick={() => setWidth("60")}>
            Narrow breadcrumb
          </Button>
          <Button size="xs" variant="outline" onClick={() => setWidth("24")}>
            Narrow to parent
          </Button>
          <Button size="xs" variant="outline" onClick={() => setWidth("16")}>
            Narrow to parent icon
          </Button>
          <Button size="xs" variant="outline" onClick={() => setWidth("full")}>
            Restore breadcrumb width
          </Button>
        </Stack>
        <Box width={width} maxW="full">
          <WorkbenchBreadcrumbView workbench={workbench} />
        </Box>
      </Stack>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "Product/Workbench/Navigation/Breadcrumbs/Document breadcrumb",
  component: DocumentBreadcrumb,
} satisfies CanvasMeta<typeof DocumentBreadcrumb>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ParentResourceAndDocument: Story = {
  id: "pstdio-workbench-guides-document-breadcrumb--parent-resource-and-document",
  description: "Narrow the breadcrumb and hover over the clipped document or parent label to see its full text.",
};
