import { Box, Button, Flex } from "@chakra-ui/react";
import { ActionErrorSlot } from "@pstdio/ui";
import type { ReactNode } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { ControlsFooterProps } from "./controls-footer";
export const SettingsControlsReset = (
  props: Omit<ControlsFooterProps, "visible"> & { error: ReactNode; dirty: boolean },
) => {
  const { t: translate } = useWorkbenchTranslation();
  // Once a source change clears the credential draft the Save footer disappears.
  if (props.contribution.apply) return props.dirty ? null : props.error;
  if (!props.contribution.reset) return null;
  return (
    <Flex gap="xs">
      <Box position="relative" flex="1" minW="0">
        {props.error && <ActionErrorSlot edge="top">{props.error}</ActionErrorSlot>}
      </Box>
      <Button
        size="sm"
        variant="ghost"
        disabled={props.pending}
        onClick={() => void props.submit(true).catch(() => undefined)}
      >
        {translate("resetDefaults")}
      </Button>
    </Flex>
  );
};
