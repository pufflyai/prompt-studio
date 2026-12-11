import { Box, Container } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ColorInput } from "@/components/param-editor/inputs/color-input";
import { createExamples } from "../../create-examples";

const meta = {
  component: ColorInput,
  fullscreen: true,
} satisfies CanvasMeta<typeof ColorInput>;
type Story = CanvasFrame<typeof meta>;
export const ClosesOnBlur: Story = {
  id: "components-inputs-param-editor-color-input--closes-on-blur",
  render: (props) => {
    return (
      <Container padding="md">
        <ColorInput {...props} />
        <Box as="button" mt="md">
          Next field
        </Box>
      </Container>
    );
  },
  args: {
    id: "theme-color",
    defaultValue: "#ff0000",
    name: "Theme Color",
    description: "Pick a theme color",
    onChange: () => {},
  },
};

export const ColorInputExamples = createExamples(meta, { ClosesOnBlur });
