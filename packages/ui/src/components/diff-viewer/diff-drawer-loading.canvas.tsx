import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ReactNode } from "react";
import type { Diff } from "./diff-drawer";
import { DiffDrawer } from "./lazy-diff";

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
  title: "UI V1/Design system/Patterns/Diff/Diff panel/Loading",
  component: DiffDrawer,
  fullscreen: true,
  decorators: [
    (Story: StoryFn) => (
      <div
        style={{
          height: "100vh",
          width: "100vw",
          border: "1px solid",
          borderColor: "var(--pstdio-border-subtle)",
          overflow: "hidden",
        }}
      >
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = CanvasFrame<typeof DiffDrawer>;
export const DeferredContent: Story = {
  id: "patterns-diff-diff-panel-loading--deferred-content",
  render: (args) => <DiffDrawer {...args} />,
  args: {
    diffs: loadingDiffs,
    onLoadDiff: waitForDiff,
  },
};
