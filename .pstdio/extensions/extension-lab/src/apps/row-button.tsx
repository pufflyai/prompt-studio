import { Box, type BoxProps } from "@chakra-ui/react";

// A whole-row button. Chakra's Button sizes nested SVGs as 1em icons, which would shrink artwork.
export const RowButton = (props: BoxProps) => (
  <Box
    as="button"
    display="flex"
    alignItems="center"
    gap="md"
    w="full"
    minW="0"
    p="0"
    bg="transparent"
    color="inherit"
    textAlign="start"
    cursor="pointer"
    focusRing="outside"
    {...props}
  />
);
