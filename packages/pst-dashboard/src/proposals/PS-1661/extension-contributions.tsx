import {
  Badge,
  Box,
  Collapsible,
  HStack,
  Icon,
  Input,
  InputGroup,
  Kbd,
  Separator,
  Stack,
  Text,
} from "@chakra-ui/react";
import { EmptyState, ListRow, ScrollArea } from "@pstdio/ui";
import { ChevronDown, ChevronRight, type LucideIcon, Search, ShieldCheck } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import type { ContributionRecordRow } from "@/modules/extensions/components/extension-contributions";
import { DetailValue } from "./extension-source";
import { access, groups } from "./planner";

export interface LayoutProps {
  source: ReactNode;
  narrow: boolean;
}

export const Keys = ({ keys }: { keys: string }) => (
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

const RecordRow = (props: { record: ContributionRecordRow; narrow: boolean }) => {
  const { record, narrow } = props;
  return (
    <Collapsible.Root>
      <Collapsible.Trigger
        display="flex"
        alignItems="center"
        w="full"
        textAlign="start"
        py="sm"
        px="xs"
        gap="sm"
        cursor="pointer"
        borderRadius="xs"
        _hover={{ bg: "bg.hover" }}
        focusVisibleRing="inside"
      >
        <Stack as="span" flex="1" gap="3xs">
          <Text as="span" textStyle="label/S/medium">
            {record.title}
          </Text>
          {record.meta && !record.keys && (
            <Text as="span" textStyle="label/XS" color="fg.muted">
              {record.meta}
            </Text>
          )}
        </Stack>
        {record.keys && <Keys keys={record.keys} />}
        <Arrow />
      </Collapsible.Trigger>
      <Collapsible.Content>
        <Stack bg="bg.subtle" gap="2xs" p={narrow ? "xs" : "sm"} borderRadius="xs">
          {record.keys && <Text textStyle="label/S/regular">{record.meta}</Text>}
          {record.cli && <DetailValue label="CLI command" value={record.cli} />}
          <DetailValue label="ID" value={record.id} />
        </Stack>
      </Collapsible.Content>
    </Collapsible.Root>
  );
};

interface SectionProps {
  label: string;
  icon: LucideIcon;
  summary: string;
  count?: number;
  children: ReactNode;
  narrow: boolean;
  defaultOpen?: boolean;
}

const Section = (props: SectionProps) => {
  const { label, icon, summary, count, children, defaultOpen, narrow } = props;
  return (
    <Collapsible.Root defaultOpen={defaultOpen}>
      <Collapsible.Trigger
        display="flex"
        alignItems="center"
        w="full"
        gap="md"
        px="xs"
        py="md"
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
          {count && (
            <Badge variant="chip" size="sm">
              {count}
            </Badge>
          )}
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

export const ContributionFoldouts = (props: LayoutProps & { selected?: string }) => {
  const { source, narrow, selected } = props;
  return (
    <ScrollArea flex="1" minH="0">
      <Stack gap="sm" px={narrow ? "md" : "xl"} py="md" pb="xl">
        {!selected && (
          <Text as="h2" textStyle="label/L/medium">
            What’s included
          </Text>
        )}
        <Stack gap="0">
          {groups.map((group) => (
            <Fragment key={group.label}>
              <Section {...group} narrow={narrow} count={group.rows.length} defaultOpen={selected === group.label}>
                <Stack gap="0" ps={narrow ? "0" : "2xl"} pb="sm">
                  {group.rows.map((record) => (
                    <RecordRow key={record.id} record={record} narrow={narrow} />
                  ))}
                </Stack>
              </Section>
              <Separator borderColor="border.subtle" />
            </Fragment>
          ))}
          {source && (
            <Section
              label={access}
              summary="Project permissions and installation details"
              icon={ShieldCheck}
              narrow={narrow}
            >
              {source}
            </Section>
          )}
        </Stack>
      </Stack>
    </ScrollArea>
  );
};

const categories = [...groups, { label: access, icon: ShieldCheck, rows: [] }];

export const ContributionDirectory = (props: LayoutProps) => {
  const { narrow, source } = props;
  const [selected, setSelected] = useState("Commands");
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const results = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) =>
        term
          ? [group.label, row.title, row.id, row.meta, row.cli, row.keys].join(" ").toLowerCase().includes(term)
          : selected === group.label,
      ),
    }))
    .filter((group) => group.rows.length);
  const choose = (label: string) => {
    setSelected(label);
    setQuery("");
  };
  const showingSource = !term && selected === access;
  return (
    <Stack
      direction={narrow ? "column" : "row"}
      gap="0"
      flex="1"
      minH="0"
      borderTopWidth="1px"
      borderColor="border.subtle"
    >
      <Stack w={narrow ? "full" : "64"} bg="bg.subtle" gap="sm" p="md" minH="0" flexShrink="0">
        <InputGroup startElement={<Icon as={Search} boxSize="4" />}>
          <Input
            size="sm"
            type="search"
            placeholder="Search contributions"
            aria-label="Search contributions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </InputGroup>
        {narrow ? (
          <ListRow
            label={term ? "All categories" : selected}
            aria-label="Choose category"
            menuPlacement="bottom-start"
            endContent={<ChevronDown />}
            menuItems={categories.map((group) => ({
              id: group.label,
              icon: <group.icon />,
              label: group.label,
              selected: !term && group.label === selected,
              onAction: () => choose(group.label),
            }))}
          />
        ) : (
          <ScrollArea minH="0">
            <Stack gap="2xs">
              {categories.map((group) => (
                <ListRow
                  key={group.label}
                  label={group.label}
                  icon={<group.icon />}
                  role="button"
                  aria-pressed={!term && selected === group.label}
                  isSelected={!term && selected === group.label}
                  endContent={
                    group.rows.length ? (
                      <Text textStyle="label/XS" color="fg.muted">
                        {group.rows.length}
                      </Text>
                    ) : null
                  }
                  onActivate={() => choose(group.label)}
                />
              ))}
            </Stack>
          </ScrollArea>
        )}
      </Stack>
      <ScrollArea flex="1" minW="0" minH="0" key={term || selected}>
        {showingSource && source}
        {!showingSource && results.length === 0 && (
          <EmptyState
            title="No matching contributions"
            description="Try a different command, shortcut or view."
            icon={<Search />}
          />
        )}
        {results.map((group) => (
          <Stack key={group.label} px={narrow ? "md" : "lg"} py="md" gap="xs">
            <HStack px="xs" gap="xs">
              <Text as="h2" textStyle="label/L/medium">
                {group.label}
              </Text>
              <Badge variant="chip" size="sm">
                {group.rows.length}
              </Badge>
            </HStack>
            <Box>
              {group.rows.map((record) => (
                <Fragment key={record.id}>
                  <RecordRow record={record} narrow={narrow} />
                  <Separator borderColor="border.subtle" />
                </Fragment>
              ))}
            </Box>
          </Stack>
        ))}
      </ScrollArea>
    </Stack>
  );
};
