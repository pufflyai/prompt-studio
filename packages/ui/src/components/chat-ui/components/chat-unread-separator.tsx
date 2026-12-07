import { chakra, HStack, Text } from "@chakra-ui/react";
import { useId } from "react";

const Squiggle = () => {
  const id = useId();
  return (
    <chakra.svg aria-hidden="true" flex="1" minW="0" h="1.5" opacity="0.6">
      <defs>
        <pattern id={id} width="12" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3 Q3 -1 6 3 T12 3" fill="none" stroke="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </chakra.svg>
  );
};

export const ChatUnreadSeparator = () => (
  <HStack role="separator" aria-label="New messages" gap="xs" color="fg.info" pb="xs">
    <Squiggle />
    <Text textStyle="label/XS/medium">New</Text>
    <Squiggle />
  </HStack>
);
