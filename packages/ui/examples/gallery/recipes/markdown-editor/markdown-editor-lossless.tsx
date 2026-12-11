import { Box, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { createExamples } from "../../create-examples";

const regressionSource = `# Source preservation

Edit one word in this sentence. Keep {{fds:text:EXAMPLE.REGULAR_INSEAM_SENTENCE}} unchanged.

| Name |Value|
|:---|---:|
| Alice | 1 |

[Prompt Studio][project]

[project]: https://example.com  "Project"

~~~json
{"enabled": true}
~~~`;
const LosslessSourceStory = (props: { source?: string }) => {
  const { source = regressionSource } = props;
  const [markdown, setMarkdown] = useState(source);
  return (
    <SimpleGrid columns={{ base: 1, lg: 2 }} gap="md">
      <Box borderWidth="1px" borderColor="border.subtle" minH="30rem">
        <MarkdownEditor defaultState={source} isEditable onChange={setMarkdown} />
      </Box>
      <Stack gap="sm" minW="0">
        <Text textStyle="label/M/medium">Emitted Markdown source</Text>
        <Box
          as="pre"
          data-testid="markdown-editor-output"
          bg="bg.subtle"
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="sm"
          minH="30rem"
          overflow="auto"
          p="sm"
          textStyle="mono/XS"
          whiteSpace="pre-wrap"
        >
          {markdown}
        </Box>
      </Stack>
    </SimpleGrid>
  );
};
const meta: CanvasMeta<typeof MarkdownEditor> = {
  component: MarkdownEditor,
};
type Story = CanvasFrame<typeof MarkdownEditor>;
export const LosslessEditing: Story = {
  id: "patterns-editors-markdown-editor-source-preservation--lossless-editing",
  render: () => <LosslessSourceStory />,
};
export const SelectAllHeadings: Story = {
  id: "patterns-editors-markdown-editor-source-preservation--select-all-headings",
  render: () => <LosslessSourceStory source={"First paragraph.\n\n\n\nSecond paragraph.\n\n\n\nThird paragraph."} />,
};

export const MarkdownEditorLosslessExamples = createExamples(meta, { LosslessEditing, SelectAllHeadings });
