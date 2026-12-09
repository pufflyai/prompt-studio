import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { IconPicker } from "@/components/primitives/icon-picker";
import { createExamples } from "../../create-examples";

const Picker = (props: { disabled?: boolean }) => {
  const [icon, setIcon] = useState<string | null>("folder");
  return (
    <Stack p="lg" align="start">
      <IconPicker value={icon} onChange={setIcon} disabled={props.disabled} />
      <Text role="status">{icon}</Text>
    </Stack>
  );
};
const meta = { title: "Design system/Components/Forms/Icon picker", component: Picker } satisfies CanvasMeta<
  typeof Picker
>;
const ChooseIcon: CanvasFrame<typeof meta> = {
  id: "components-inputs-icon-picker--choose-icon",
};
const Disabled: CanvasFrame<typeof meta> = {
  id: "components-inputs-icon-picker--disabled",
  args: { disabled: true },
};

export const IconPickerExamples = createExamples(meta, { ChooseIcon, Disabled });
