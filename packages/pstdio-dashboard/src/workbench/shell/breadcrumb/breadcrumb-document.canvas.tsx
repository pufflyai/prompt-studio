import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useRef, useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchBreadcrumbView } from "./breadcrumb-view";

const DocumentBreadcrumb = () => {
  const [width, setWidth] = useState("100%");
  const trail = useRef<HTMLDivElement>(null);
  const clip = (part: "document" | "parent" | "icon") => {
    const nav = trail.current?.querySelector("nav");
    const labels = nav?.querySelectorAll<HTMLElement>(".workbench-breadcrumb-label");
    if (!nav || !labels) return;
    const label = labels[labels.length - (part === "document" ? 1 : 2)];
    if (!label) return;
    const offset = label.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    setWidth(`${offset + (part === "icon" ? -2 : label.scrollWidth / 2)}px`);
  };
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
      <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "row", gap: "var(--ui-spacing)", flexWrap: "wrap" }}>
          <SdkButton data-size="xs" data-variant="outline" onClick={() => clip("document")}>
            Narrow breadcrumb
          </SdkButton>
          <SdkButton data-size="xs" data-variant="outline" onClick={() => clip("parent")}>
            Narrow to parent
          </SdkButton>
          <SdkButton data-size="xs" data-variant="outline" onClick={() => clip("icon")}>
            Narrow to parent icon
          </SdkButton>
          <SdkButton data-size="xs" data-variant="outline" onClick={() => setWidth("100%")}>
            Restore breadcrumb width
          </SdkButton>
        </div>
        <div ref={trail} style={{ width, maxWidth: "100%" }}>
          <WorkbenchBreadcrumbView workbench={workbench} />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Navigation/Breadcrumbs/Document breadcrumb",
  component: DocumentBreadcrumb,
} satisfies CanvasMeta<typeof DocumentBreadcrumb>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ParentResourceAndDocument: Story = {
  id: "pstdio-workbench-guides-document-breadcrumb--parent-resource-and-document",
  description: "Narrow the breadcrumb and hover over the clipped document or parent label to see its full text.",
};
