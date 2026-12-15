import { HStack } from "@chakra-ui/react";
import type { ReactNode } from "react";

export const StatusWidget = (props: { icon: ReactNode; label: string }) => (
  <HStack h="full" w="max-content" gap="xs" textStyle="label/XS/medium" whiteSpace="nowrap">
    {props.icon}
    <span>{props.label}</span>
  </HStack>
);
