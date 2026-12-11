import { HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import type { ReactNode } from "react";

interface TeamSectionProps {
  title: string;
  description?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
}

/** A tab section inside the host's Teams settings page. */
export const TeamSection = ({ title, description, headerActions, children }: TeamSectionProps) => (
  <Stack h="full" minH="0" gap="0" minW="0">
    <Stack as="header" flexShrink="0" gap="sm" px="lg" py="md" maxW="3xl" w="full" mx="auto">
      <HStack justify="space-between" gap="sm" flexWrap="wrap" minW="0">
        <Text as="h2" textStyle="label/M/medium">
          {title}
        </Text>
        {headerActions}
      </HStack>
      {description}
    </Stack>
    <ScrollArea flex="1" minH="0">
      <Stack gap="md" px="lg" pb="lg" minW="0" maxW="3xl" w="full" mx="auto">
        {children}
      </Stack>
    </ScrollArea>
  </Stack>
);
