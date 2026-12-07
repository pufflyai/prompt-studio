import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../model";
import type { ViewToolbarAction } from "../model/registries/renderers/view-toolbar-action";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { ViewToolbarActions } from "./view-toolbar-actions";

const actions: ViewToolbarAction[] = [
  { id: "run", label: "Run experiment", presentation: "primary" },
  { id: "refresh", label: "Refresh results" },
];
const Toolbar = (props: { actions: ViewToolbarAction[] }) => {
  const { actions } = props;
  const [workbench] = useState(() => createWorkbench());
  const [lastAction, setLastAction] = useState("None");
  return (
    <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-lg)" }}>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SdkButton data-size="xs" data-variant="ghost">
          Filter
        </SdkButton>
        <SdkButton data-size="xs" data-variant="ghost">
          Display
        </SdkButton>
        <ViewToolbarActions
          workbench={workbench}
          actions={actions.map((action) => ({ ...action, run: () => setLastAction(action.label ?? action.id) }))}
        />
      </div>
      <p>Last action: {lastAction}</p>
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Views/Native toolbar actions",
  component: Toolbar,
  args: { actions },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof Toolbar>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const VisibleActions: Story = {
  id: "pstdio-workbench-reference-core-api-native-toolbar-actions--visible-actions",
};
export const NoActions: Story = {
  id: "pstdio-workbench-reference-core-api-native-toolbar-actions--no-actions",
  args: { actions: [] },
};
export const HiddenActions: Story = {
  id: "pstdio-workbench-reference-core-api-native-toolbar-actions--hidden-actions",
  args: { actions: actions.map((action) => ({ ...action, when: "false" })) },
};
