import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import type { ViewToolbarAction } from "pstdio-dashboard/workbench-source/model/registries/renderers/view-toolbar-action.ts";
import { ViewToolbarActions } from "pstdio-dashboard/workbench-source/renderers/view-toolbar-actions.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { useState } from "react";

const actions: ViewToolbarAction[] = [
  { id: "run", label: "Run experiment", presentation: "primary" },
  { id: "refresh", label: "Refresh results" },
];
const Toolbar = (props: { actions: ViewToolbarAction[] }) => {
  const { actions } = props;
  const [workbench] = useState(() => createWorkbench());
  const [lastAction, setLastAction] = useState("None");
  return (
    <Stack p="sm">
      <HStack gap="2xs">
        <Button size="2xs" variant="ghost">
          Filter
        </Button>
        <Button size="2xs" variant="ghost">
          Display
        </Button>
        <ViewToolbarActions
          workbench={workbench}
          actions={actions.map((action) => ({ ...action, run: () => setLastAction(action.label ?? action.id) }))}
        />
      </HStack>
      <Text>Last action: {lastAction}</Text>
    </Stack>
  );
};
const meta = {
  title: "Product/Workbench/Views/Native toolbar actions",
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
