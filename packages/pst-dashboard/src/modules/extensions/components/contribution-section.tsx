import { Badge, Collapsible, HStack, Icon, Text } from "@chakra-ui/react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const Arrow = () => (
  <Collapsible.Context>
    {({ open }) => <Icon as={open ? ChevronDown : ChevronRight} boxSize="4" color="fg.muted" />}
  </Collapsible.Context>
);

interface SectionProps {
  label: string;
  icon: LucideIcon;
  summary: string;
  count: number;
  children: ReactNode;
  defaultOpen?: boolean;
}

export const ContributionSection = (props: SectionProps) => {
  const { label, icon, summary, count, children, defaultOpen } = props;
  return (
    <Collapsible.Root
      lazyMount
      defaultOpen={defaultOpen}
      borderBottomWidth="1px"
      borderColor="border.subtle"
      _last={{ borderBottomWidth: "0" }}
    >
      <Collapsible.Trigger
        display="flex"
        alignItems="center"
        w="full"
        gap="md"
        px="xs"
        py="compact"
        textAlign="start"
        cursor="pointer"
        borderRadius="xs"
        _hover={{ bg: "bg.hover" }}
        focusVisibleRing="inside"
      >
        <Icon as={icon} boxSize="5" color="fg.muted" />
        <HStack as="span" gap="xs" flex={{ base: "1", md: "0 0 auto" }} minW={{ base: "0", md: "56" }}>
          <Text as="span" textStyle="label/M/medium">
            {label}
          </Text>
          <Badge variant="chip" size="sm">
            {count}
          </Badge>
        </HStack>

        <Text as="span" hideBelow="md" truncate aria-hidden flex="1" textStyle="label/S/regular" color="fg.muted">
          {summary}
        </Text>
        <Arrow />
      </Collapsible.Trigger>
      <Collapsible.Content>{children}</Collapsible.Content>
    </Collapsible.Root>
  );
};
