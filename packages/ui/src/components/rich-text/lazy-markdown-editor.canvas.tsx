import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { LazyMarkdownEditor } from "./lazy-markdown-editor";
import { MarkdownEditorSkeleton } from "./markdown-editor-skeleton";

const meta: CanvasMeta<typeof LazyMarkdownEditor> = {
  title: "UI V1/Design system/Patterns/Editors/Lazy Markdown editor",
  component: LazyMarkdownEditor,
  args: { defaultState: "# Ticket description\n\nThe editor loads when this view opens.", isEditable: true },
};
export default meta;
type Story = CanvasFrame<typeof LazyMarkdownEditor>;
const LoadingPreview = () => {
  const [fullWidth, setFullWidth] = useState(false);
  const [inset, setInset] = useState(true);
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", minWidth: 0 }}>
      <div className="pstdio-row">
        <Button onClick={() => setFullWidth(!fullWidth)}>Toggle full width</Button>
        <Button onClick={() => setInset(!inset)}>Toggle inset</Button>
      </div>
      <MarkdownEditorSkeleton fullWidth={fullWidth} padding={inset ? undefined : "0"} />
    </div>
  );
};
export const Default: Story = {
  id: "patterns-editors-lazy-markdown-editor--default",
};
export const Loading: Story = {
  id: "patterns-editors-lazy-markdown-editor--loading",
  description: "The loading column shares the editor's maximum width and inset, including full-width surfaces.",
  render: () => <LoadingPreview />,
};
