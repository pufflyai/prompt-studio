import { Text } from "@chakra-ui/react";
import type { ReactNode } from "react";

export const ActivityTyping = (props: { children: ReactNode }) => (
  <Text role="status" color="fg.muted" textStyle="label/S/regular" overflowWrap="anywhere" px="md" py="xs">
    {props.children}
  </Text>
);
