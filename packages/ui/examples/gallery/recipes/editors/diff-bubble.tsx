import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { DiffBubble } from "@/components/diff-viewer/diff-bubble";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof DiffBubble> = {
  component: DiffBubble,
  args: {
    fileName: "src/index.ts",
    additions: 12,
    deletions: 4,
  },
};
type Story = CanvasFrame<typeof DiffBubble>;
export const Default: Story = {
  id: "patterns-diff-diff-bubble--default",
};
export const Ghost: Story = {
  id: "patterns-diff-diff-bubble--ghost",
  args: {
    variant: "ghost",
    label: "Changes",
  },
};
export const NoFileName: Story = {
  id: "patterns-diff-diff-bubble--no-file-name",
  args: {
    fileName: undefined,
    label: "Modified",
  },
};
export const GhostNoFileName: Story = {
  id: "patterns-diff-diff-bubble--ghost-no-file-name",
  args: {
    variant: "ghost",
    fileName: undefined,
    label: "Total diff:",
  },
};
export const Small: Story = {
  id: "patterns-diff-diff-bubble--small",
  args: {
    variant: "ghost",
    size: "small",
    fileName: undefined,
  },
};
export const Clickable: Story = {
  id: "patterns-diff-diff-bubble--clickable",
  args: {
    variant: "ghost",
    size: "small",
    fileName: undefined,
    onClick: () => {},
  },
};
export const LongFileName: Story = {
  id: "patterns-diff-diff-bubble--long-file-name",
  args: {
    fileName: "src/very/long/path/to/a/deeply/nested/file/component-with-a-very-long-name.tsx",
  },
};
export const LargeDiff: Story = {
  id: "patterns-diff-diff-bubble--large-diff",
  args: {
    additions: 1240,
    deletions: 892,
  },
};

export const DiffBubbleExamples = createExamples(meta, {
  Default,
  Ghost,
  NoFileName,
  GhostNoFileName,
  Small,
  Clickable,
  LongFileName,
  LargeDiff,
});
