import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ResourceAnchorPage, ResourceRef } from "@pstdio/sdk/extensions";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { RelatedResources } from "pstdio-dashboard/workbench-source/shell/resource-links/related-resources.tsx";
import type { ResourceLinksService } from "pstdio-dashboard/workbench-source/shell/resource-links/resource-links-types.ts";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";

const ticket: ResourceRef = {
  type: "session",
  id: "session",
  extensionId: "pstdio",
  projectId: "project",
  label: "Review the release",
};
const artifact: ResourceRef = {
  type: "pull-request",
  id: "https://github.com/pufflyai/prompt-studio/pull/1602",
  extensionId: "pstdio.github",
  projectId: "project",
  label: "pufflyai/prompt-studio #1602",
  icon: "git-pull-request",
};
const workspace: ResourceRef = {
  type: "workspace",
  id: "worktree",
  extensionId: "pstdio",
  projectId: "project",
  label: "WS-180 · Implementation",
  icon: "folder",
};
const missing: ResourceRef = { type: "note", id: "deleted-resource", extensionId: "notes", projectId: "project" };
const service = (items: ResourceAnchorPage["items"], fail = false): ResourceLinksService => ({
  list: async () => {
    if (fail) throw new Error("The connection was interrupted. Try again.");
    return { items };
  },
  add: async () => undefined,
  remove: async () => undefined,
  search: async () => [
    { resource: artifact, description: "GitHub" },
    { resource: workspace, description: "Workspaces" },
  ],
  resolve: async () => [
    { resource: artifact, open: async () => undefined },
    { resource: workspace, open: async () => undefined },
  ],
  subscribe: () => () => undefined,
});
const meta = {
  title: "Product/Workbench/Resource links/Resource links",
  component: RelatedResources,
  args: { resource: ticket, onClose: () => undefined },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Dialog.Root open>
          <Dialog.Positioner>
            <Dialog.Content maxW="md" textAlign="start">
              <Story />
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof RelatedResources>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Related: Story = {
  id: "workbench-resource-links--related",
  args: {
    service: service([
      { source: ticket, target: { ...artifact, role: "result" } },
      { source: workspace, target: { ...ticket, role: "primary" } },
      { source: ticket, target: missing },
    ]),
  },
};
export const Empty: Story = {
  id: "workbench-resource-links--empty",
  args: { service: service([]) },
};
export const Failure: Story = {
  id: "workbench-resource-links--failure",
  args: { service: service([], true) },
};
export const Loading: Story = {
  id: "workbench-resource-links--loading",
  args: { service: { ...service([]), list: () => new Promise(() => {}) } },
};
