import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { AutomationSettingsView } from "./automation-settings-panel";

const groups = [
  {
    id: "reports",
    displayName: "Project reports",
    icon: "ChartLine",
    disabled: false,
    automations: [
      { id: "daily", title: "Prepare the daily report", cron: "0 9 * * *", enabled: true },
      { id: "weekly", title: "Send the weekly summary", cron: "0 9 * * 1", enabled: false },
    ],
  },
  {
    id: "sync",
    displayName: "Calendar",
    icon: "Calendar",
    disabled: false,
    automations: [{ id: "refresh", title: "Refresh the calendar", cron: "0 * * * *", enabled: true }],
  },
];

const meta = {
  title: "Product/Settings/Automations",
  component: AutomationSettingsView,
  args: { groups, onToggle: async () => {} },
  decorators: [
    (Story) => (
      <Box maxW="xl" p="lg">
        <Story />
      </Box>
    ),
  ],
} satisfies CanvasMeta<typeof AutomationSettingsView>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ByExtension: Story = {
  id: "settings-automations--by-extension",
  description: "Switch scheduled tasks on or off. Changes stay in this preview.",
  render: () => {
    const [current, setCurrent] = useState(groups);
    return (
      <AutomationSettingsView
        groups={current}
        onToggle={async ({ instanceId, automationId, enabled }) =>
          setCurrent((items) =>
            items.map((item) =>
              item.id !== instanceId
                ? item
                : {
                    ...item,
                    automations: item.automations.map((row) => (row.id === automationId ? { ...row, enabled } : row)),
                  },
            ),
          )
        }
      />
    );
  },
};
export const UpdatingExtension: Story = {
  id: "settings-automations--updating-extension",
  args: { groups: [{ ...groups[0], disabled: true }, groups[1]] },
};
export const Empty: Story = { id: "settings-automations--empty", args: { groups: [] } };
