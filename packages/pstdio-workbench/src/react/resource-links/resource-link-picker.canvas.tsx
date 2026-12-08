import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ResourceLinkPicker } from "pstdio-dashboard/workbench-source/shell/resource-links/resource-link-picker.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";

const meta = {
  title: "Product/Workbench/Resource links/Resource link picker",
  component: ResourceLinkPicker,
  args: {
    excludeKey: "",
    busy: false,
    onCancel: () => undefined,
    onSelect: async () => undefined,
    service: {
      list: async () => ({ items: [] }),
      add: async () => undefined,
      remove: async () => undefined,
      search: async () => [
        {
          resource: {
            type: "pull-request",
            id: "https://github.com/pufflyai/prompt-studio/pull/1602",
            extensionId: "pstdio.github",
            label: "pufflyai/prompt-studio #1602",
          },
          description: "GitHub pull request",
        },
        { resource: { type: "note", id: "notes", extensionId: "notes", label: "Project notes" }, description: "Notes" },
      ],
      resolve: async () => [],
      subscribe: () => () => undefined,
    },
  },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof ResourceLinkPicker>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Search: Story = {
  id: "workbench-resource-link-picker--search",
};
export const Empty: Story = {
  id: "workbench-resource-link-picker--empty",
  args: { service: { ...meta.args.service, search: async () => [] } },
};
export const Failure: Story = {
  id: "workbench-resource-link-picker--failure",
  args: {
    service: {
      ...meta.args.service,
      search: async () => {
        throw new Error("The owner search is unavailable.");
      },
    },
  },
};
