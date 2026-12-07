import { Container } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ColorInput } from "./color-input";

const meta = {
  title: "UI V1/Design system/Patterns/Parameter editor/Color input",
  component: ColorInput,
  fullscreen: true,
} satisfies CanvasMeta<typeof ColorInput>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ClosesOnBlur: Story = {
  id: "components-inputs-param-editor-color-input--closes-on-blur",
  render: (props) => {
    return (
      <Container padding="md">
        <ColorInput {...props} />
        <button style={{ marginTop: "var(--pstdio-space-xl)" }}>Next field</button>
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
