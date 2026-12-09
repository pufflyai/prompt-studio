import { Button, HStack, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { LazyMarkdownEditor } from "@/components/rich-text/lazy-markdown-editor";
import { MarkdownEditorSkeleton } from "@/components/rich-text/markdown-editor-skeleton";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof LazyMarkdownEditor> = {
  component: LazyMarkdownEditor,
  args: { defaultState: "# Ticket description\n\nThe editor loads when this view opens.", isEditable: true },
};
type Story = CanvasFrame<typeof LazyMarkdownEditor>;
const LoadingPreview = () => {
  const [fullWidth, setFullWidth] = useState(false);
  const [inset, setInset] = useState(true);
  return (
    <Stack gap="md" minW="0">
      <HStack>
        <Button onClick={() => setFullWidth(!fullWidth)}>Toggle full width</Button>
        <Button onClick={() => setInset(!inset)}>Toggle inset</Button>
      </HStack>
      <MarkdownEditorSkeleton fullWidth={fullWidth} padding={inset ? undefined : "0"} />
    </Stack>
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

export const LazyMarkdownEditorExamples = createExamples(meta, { Default, Loading });
