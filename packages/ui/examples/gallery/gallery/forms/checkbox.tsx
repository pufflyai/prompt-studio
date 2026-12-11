import { Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ReactNode } from "react";
import { Checkbox } from "@/components/primitives/checkbox";
import { createExamples } from "../../create-examples";

const meta = {
  component: Checkbox,
  decorators: [
    (Story: () => ReactNode) => (
      <div style={{ padding: "24px", width: "320px" }}>
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof Checkbox>;
type Story = CanvasFrame<typeof meta>;
const Default: Story = {
  id: "components-inputs-checkbox--default",
};
const DefaultChecked: Story = {
  id: "components-inputs-checkbox--default-checked",
  args: {
    defaultChecked: true,
  },
};
const WithLabel: Story = {
  id: "components-inputs-checkbox--with-label",
  args: {
    children: "Enable project template",
  },
};
const Disabled: Story = {
  id: "components-inputs-checkbox--disabled",
  args: {
    disabled: true,
    children: "Unavailable",
  },
};
const DisabledChecked: Story = {
  id: "components-inputs-checkbox--disabled-checked",
  args: {
    disabled: true,
    defaultChecked: true,
    children: "Locked on",
  },
};
const Sizes: Story = {
  id: "components-inputs-checkbox--sizes",
  render: () => (
    <Stack gap="md">
      <Checkbox size="sm">Small</Checkbox>
      <Checkbox size="md">Medium</Checkbox>
      <Checkbox size="lg">Large</Checkbox>
    </Stack>
  ),
};

export const CheckboxExamples = createExamples(meta, {
  Default,
  DefaultChecked,
  WithLabel,
  Disabled,
  DisabledChecked,
  Sizes,
});
