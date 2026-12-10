import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ReactNode } from "react";
import type { Diff } from "@/components/diff-viewer/diff-drawer";
import { DiffDrawer } from "@/components/diff-viewer/lazy-diff";
import { createExamples } from "../../create-examples";

type StoryFn = () => ReactNode;
const waitForDiff = () => new Promise<void>(() => undefined);
const loadingDiffs: Diff[] = [
  {
    change: "modified",
    oldPath: "src/lazy-file.ts",
    newPath: "src/lazy-file.ts",
    additions: 4,
    deletions: 2,
  },
];
const meta: CanvasMeta<typeof DiffDrawer> = {
  component: DiffDrawer,
  fullscreen: true,
  decorators: [
    (Story: StoryFn) => (
      <Box
        height="var(--gallery-viewport, 100vh)"
        width="100vw"
        border="1px solid"
        borderColor="border.subtle"
        overflow="hidden"
      >
        <Story />
      </Box>
    ),
  ],
};
type Story = CanvasFrame<typeof DiffDrawer>;
export const DeferredContent: Story = {
  id: "patterns-diff-diff-panel-loading--deferred-content",
  render: (args) => <DiffDrawer {...args} />,
  args: {
    diffs: loadingDiffs,
    onLoadDiff: waitForDiff,
  },
};

export const DiffDrawerLoadingExamples = createExamples(meta, { DeferredContent });
