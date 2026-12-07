import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { type ComponentProps, useEffect, useState } from "react";
import { createWorkbench } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchStatusBar } from "./workbench-panels";

const workbench = createWorkbench();
const registerItem = (input: { id: string; label: string; order: number; slot: "leading" | "trailing" }) => {
  workbench.views.registerView({
    id: input.id,
    title: input.label,
    body: {
      kind: "react",
      render: () => (
        <p className="dashboard-label-body" style={{ paddingInline: "var(--pstdio-space-lg)" }}>
          {input.label}
        </p>
      ),
    },
  });
  workbench.statusBar.registerItem({
    id: `${input.id}.status-bar-item`,
    viewId: input.id,
    slot: input.slot,
    order: input.order,
  });
};
registerItem({ id: "planner.branch", label: "main", order: 20, slot: "leading" });
registerItem({ id: "sync.connection", label: "Connected", order: 10, slot: "leading" });
registerItem({ id: "tasks.progress", label: "3 tasks", order: 10, slot: "trailing" });
const meta = {
  title: "UI V1/Product/Workbench/Status bar",
  component: WorkbenchStatusBar,
  description:
    "The status bar aligns with the outer panel frame. Widgets use a single surface with list item corners, 2px vertical margins and 2xs gaps. Hover uses the tab background across the whole widget.",
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStatusBar>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SeveralOwnersInOrder: Story = {
  id: "pstdio-workbench-reference-core-api-status-bar--several-owners-in-order",
  args: { workbench },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <div style={{ height: "2rem", width: "100%" }}>
          <Story />
        </div>
      </WorkbenchThemeProvider>
    ),
  ],
};
const reorderWorkbench = createWorkbench();
for (const title of ["Connection", "Performance"]) {
  reorderWorkbench.views.registerView({
    id: title,
    title,
    body: {
      kind: "react",
      render: () => (
        <p className="dashboard-label-caption" style={{ paddingInline: "var(--pstdio-space-md)" }}>
          {title}
        </p>
      ),
    },
  });
  reorderWorkbench.statusBar.registerItem({ id: title, viewId: title, slot: "trailing" });
}
reorderWorkbench.views.registerView({
  id: "workspace",
  title: "Workspace",
  body: {
    kind: "react",
    render: () => <p className="dashboard-label-caption">Workspace</p>,
  },
});
reorderWorkbench.statusBar.registerItem({ id: "workspace", viewId: "workspace", slot: "center" });
reorderWorkbench.views.registerView({
  id: "iframe-widget",
  title: "Iframe widget",
  body: {
    kind: "react",
    render: () => (
      <Box asChild w="32" h="full">
        <iframe
          title="Status widget editor"
          sandbox="allow-scripts"
          srcDoc='<button onclick="this.textContent = Number(this.textContent) + 1">0</button>'
        />
      </Box>
    ),
  },
});
reorderWorkbench.statusBar.registerItem({ id: "iframe-widget", viewId: "iframe-widget", slot: "leading" });
export const ReorderableItems: Story = {
  id: "pstdio-workbench-reference-core-api-status-bar--reorderable-items",
  ...SeveralOwnersInOrder,
  args: { workbench: reorderWorkbench },
  description:
    "Drag the widget surface or the padding around an inline iframe. The rounded placeholder has the widget's size and shows exactly where it will land. Other widgets make room at the destination. Right-click or use Alt+Shift+Left/Right to change alignment.",
};
const mixedWorkbench = createWorkbench();
for (const slot of ["leading", "trailing"] as const) {
  for (const kind of ["label", "button"] as const) {
    const id = `${slot}.${kind}`;
    mixedWorkbench.views.registerView({
      id,
      title: id,
      body: {
        kind: "react",
        render: () =>
          kind === "label" ? (
            <p className="dashboard-label-body" style={{ paddingInline: "var(--pstdio-space-lg)" }}>
              {slot} status
            </p>
          ) : (
            <SdkButton data-size="xs" data-variant="ghost">
              {slot} action
            </SdkButton>
          ),
      },
    });
    mixedWorkbench.statusBar.registerItem({ id, viewId: id, slot });
  }
}
export const MixedItemHeights: Story = {
  id: "pstdio-workbench-reference-core-api-status-bar--mixed-item-heights",
  ...SeveralOwnersInOrder,
  args: { workbench: mixedWorkbench },
  description: "Text and buttons in both slots share the vertical center without layout wrappers in the views.",
};
// Items often appear later, for example when a setting turns a feature on.
const lateWorkbench = createWorkbench();
lateWorkbench.views.registerView({
  id: "late.item",
  title: "Late item",
  body: {
    kind: "react",
    render: () => (
      <p className="dashboard-label-body" style={{ paddingInline: "var(--pstdio-space-lg)" }}>
        Registered after mount
      </p>
    ),
  },
});
lateWorkbench.views.registerView({
  id: "first.item",
  title: "First item",
  body: {
    kind: "react",
    render: () => (
      <p className="dashboard-label-body" style={{ paddingInline: "var(--pstdio-space-lg)" }}>
        First item
      </p>
    ),
  },
});
lateWorkbench.statusBar.registerItem({ id: "first.item", viewId: "first.item", slot: "leading" });
export const ItemRegisteredAfterMount: Story = {
  id: "pstdio-workbench-reference-core-api-status-bar--item-registered-after-mount",
  ...SeveralOwnersInOrder,
  args: { workbench: lateWorkbench },
};
const detailWorkbench = createWorkbench();
const ActivityDetails = () => {
  const [count, setCount] = useState(0);
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTicks((value) => value + 1), 50);
    return () => clearInterval(timer);
  }, []);
  return (
    <div data-activity-ticks={ticks}>
      <SdkButton data-size="sm" onClick={() => setCount((value) => value + 1)}>
        Activity checked {count} times
      </SdkButton>
    </div>
  );
};
detailWorkbench.modes.registerMode({ id: "active", activate: () => undefined });
detailWorkbench.modes.registerMode({ id: "other", activate: () => undefined });
detailWorkbench.modes.registerMode({ id: "replaced", chrome: { status: false }, activate: () => undefined });
detailWorkbench.views.registerView({
  id: "status.trigger",
  title: "Activity",
  body: {
    kind: "react",
    render: () => (
      <p className="dashboard-label-caption" style={{ paddingInline: "var(--pstdio-space-md)" }}>
        Activity
      </p>
    ),
  },
});
detailWorkbench.views.registerView({
  id: "status.details",
  title: "Activity details",
  body: { kind: "react", render: () => <ActivityDetails /> },
});
detailWorkbench.statusBar.registerItem({
  id: "activity",
  viewId: "status.trigger",
  popoverViewId: "status.details",
  slot: "trailing",
  isVisible: () => detailWorkbench.modes.getActiveModeId() !== "other",
});
const StatusDetailsExample = (props: ComponentProps<typeof WorkbenchStatusBar>) => {
  const { workbench } = props;
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  return <WorkbenchStatusBar {...props} visible={props.visible !== false && !fullscreen} />;
};
export const DetailPopover: Story = {
  id: "pstdio-workbench-reference-core-api-status-bar--detail-popover",
  ...SeveralOwnersInOrder,
  description:
    "Details are prepared before opening. Open Activity, check it, and close with Escape. Hidden details pause their timer and keep their count when reopened.",
  args: { workbench: detailWorkbench },
  render: (args) => <StatusDetailsExample {...args} />,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <div style={{ height: "20rem", display: "flex", alignItems: "end" }}>
          <Story />
        </div>
      </WorkbenchThemeProvider>
    ),
  ],
};

export const Empty: Story = {
  ...SeveralOwnersInOrder,
  id: "pstdio-workbench-reference-core-api-status-bar--empty",
  args: { workbench: createWorkbench() },
};
