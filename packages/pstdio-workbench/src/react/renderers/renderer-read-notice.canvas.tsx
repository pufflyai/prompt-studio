import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { RendererReadNotice } from "pstdio-dashboard/workbench-source/renderers/renderer-read-notice.tsx";

const meta = {
  title: "Product/Workbench/Views/Read failure",
  component: RendererReadNotice,
  args: { error: "The view could not be refreshed. Try again.", retry: () => {} },
} satisfies CanvasMeta<typeof RendererReadNotice>;
export default meta;
type Story = CanvasFrame<typeof RendererReadNotice>;
export const InitialFailure: Story = {
  id: "renderers-read-failure--initial-failure",
  args: { initial: true },
};
export const RetainedContent: Story = {
  id: "renderers-read-failure--retained-content",
  render: (args) => (
    <Stack position="relative" gap="md">
      <RendererReadNotice {...args} />
      <Text>Previously loaded content remains visible.</Text>
    </Stack>
  ),
};
