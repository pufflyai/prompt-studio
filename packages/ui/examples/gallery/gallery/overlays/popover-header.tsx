import { Stack } from "@chakra-ui/react";
import { Cloud, Gauge, Play } from "lucide-react";
import { PopoverHeader } from "@/components/overlays/popover-header";
import { CopyButton } from "@/components/primitives/copy-button";
import { createExamples } from "../../create-examples";

const meta = {};

export const TitledPopovers = () => (
  <Stack gap="md">
    <PopoverHeader icon={<Cloud />} title="Prompt Studio Cloud" />
    <PopoverHeader
      icon={<Gauge />}
      title="Performance"
      actions={<CopyButton label="Copy performance snapshot" text='{"frameRate":60}' />}
    />
    <PopoverHeader icon={<Play />} title="Auto Build" />
  </Stack>
);

export const PopoverHeaderExamples = createExamples(meta, { TitledPopovers });
