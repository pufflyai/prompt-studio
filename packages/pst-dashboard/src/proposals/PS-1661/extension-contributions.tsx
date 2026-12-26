import { Badge, Box, Collapsible, HStack, Icon, Kbd, Stack, Text } from "@chakra-ui/react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { ContributionRecordRow } from "@/modules/extensions/components/extension-contributions";
import { CopyValue } from "./extension-source";
import { groups } from "./planner";

const Keys = ({ keys }: { keys: string }) => (
  <HStack as="span" gap="2xs">
    {keys.split("+").map((key) => (
      <Kbd key={key} size="sm">
        {key}
      </Kbd>
    ))}
  </HStack>
);

const Arrow = () => (
  <Collapsible.Context>
    {({ open }) => <Icon as={open ? ChevronDown : ChevronRight} boxSize="4" color="fg.muted" />}
  </Collapsible.Context>
);

interface RecordListProps {
  records: ContributionRecordRow[];
  narrow: boolean;
}

const RecordList = (props: RecordListProps) => {
  const { records, narrow } = props;
  return (
    <Stack as="ul" gap="0" listStyleType="none">
      {records.map((record) => (
        <Stack
          key={record.id}
          as="li"
          direction={narrow ? "column" : "row"}
          align={narrow ? "start" : "center"}
          px="xs"
          py="sm"
          gap={narrow ? "2xs" : "md"}
          borderBottomWidth="1px"
          borderColor="border.subtle"
          _last={{ borderBottomWidth: "0" }}
        >
          <Stack gap="3xs" flex="1" minW="0" maxW="full">
            <Text textStyle="label/S/medium">{record.title}</Text>
            {record.meta && (
              <Text textStyle="label/XS" color="fg.muted">
                {record.meta}
              </Text>
            )}
          </Stack>
          {record.keys && <Keys keys={record.keys} />}
          {record.cli && (
            <HStack gap="xs" maxW="full">
              <Text as="code" textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
                {record.cli}
              </Text>
              <CopyValue label={`Copy command for ${record.title}`} value={record.cli} />
            </HStack>
          )}
        </Stack>
      ))}
    </Stack>
  );
};

interface SectionProps {
  label: string;
  icon: LucideIcon;
  summary: string;
  count: number;
  children: ReactNode;
  narrow: boolean;
}

const Section = (props: SectionProps) => {
  const { label, icon, summary, count, children, narrow } = props;
  return (
    <Collapsible.Root lazyMount borderBottomWidth="1px" borderColor="border.subtle" _last={{ borderBottomWidth: "0" }}>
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
        <HStack as="span" gap="xs" flex={narrow ? "1" : undefined} minW={narrow ? "0" : "56"}>
          <Text as="span" textStyle="label/M/medium">
            {label}
          </Text>
          <Badge variant="chip" size="sm">
            {count}
          </Badge>
        </HStack>
        {!narrow && (
          <Text as="span" flex="1" textStyle="label/S/regular" color="fg.muted">
            {summary}
          </Text>
        )}
        <Arrow />
      </Collapsible.Trigger>
      <Collapsible.Content>{children}</Collapsible.Content>
    </Collapsible.Root>
  );
};

export const ContributionFoldouts = ({ narrow }: { narrow: boolean }) => (
  <Stack as="section" gap="xs">
    <Text as="h2" textStyle="label/L/medium">
      What’s included
    </Text>
    <Stack gap="0">
      {groups.map((group) => (
        <Section key={group.label} {...group} narrow={narrow} count={group.rows.length}>
          <Box ps={narrow ? "0" : "2xl"} pb="sm">
            <RecordList records={group.rows} narrow={narrow} />
          </Box>
        </Section>
      ))}
    </Stack>
  </Stack>
);
