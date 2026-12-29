import { Badge, Center, HStack, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { ExtensionIcon } from "./extension-icon";

interface HeaderProps {
  extension: { displayName: string; icon?: string };
  version?: string | null;
  children: ReactNode;
}
export const ExtensionDetailHeader = ({ extension, version, children }: HeaderProps) => {
  const name = extension.displayName;
  const split = Math.max(0, name.length - 12);
  return (
    <HStack px={{ base: "md", md: "xl" }} py="md" gap="md" flexWrap="wrap">
      <HStack gap="md" flex="1" flexBasis="64" minW="0">
        <Center
          boxSize={{ base: "12", md: "16" }}
          flexShrink="0"
          bg="bg.accent-primary.default"
          color="fg.button.primary.default"
          borderRadius="sm"
        >
          <ExtensionIcon name={extension.icon} size="md" />
        </Center>
        <HStack minW="0" gap="sm" flexWrap="wrap">
          <Text as="h1" textStyle="heading/M" display="flex" minW="0" maxW="full" title={name} aria-label={name}>
            <Text as="span" minW="0" whiteSpace="pre" overflow="hidden" textOverflow="ellipsis">
              {name.slice(0, split)}
            </Text>
            <Text as="span" flexShrink="0" whiteSpace="pre-wrap" overflowWrap="anywhere" maxW="full">
              {name.slice(split)}
            </Text>
          </Text>
          {version && (
            <Badge size="sm" variant="chip" maxW="full">
              <Text as="span" truncate title={version}>
                v{version}
              </Text>
            </Badge>
          )}
        </HStack>
      </HStack>
      <HStack gap="md" justify="end" flexWrap="wrap" ms="auto" maxW="full">
        {children}
      </HStack>
    </HStack>
  );
};
