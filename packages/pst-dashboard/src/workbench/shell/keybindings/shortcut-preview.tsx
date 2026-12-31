import { Box } from "@chakra-ui/react";
import { PaletteShortcut, Tooltip } from "@pstdio/ui";
import { placeShortcut } from "./shortcut-placement";

export const ShortcutPreview = ({ binding }: { binding: string }) => (
  <Tooltip
    ref={placeShortcut}
    open
    positioning={{ placement: "right", hideWhenDetached: true }}
    contentProps={{ pointerEvents: "none" }}
    content={<PaletteShortcut binding={binding.split(" → ")} />}
  >
    <Box as="span" aria-hidden="true" display="inline-block" w="0" h="1" />
  </Tooltip>
);
