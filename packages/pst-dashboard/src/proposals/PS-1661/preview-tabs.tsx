import { Badge, Box, Button, Flex, HStack, Icon, SimpleGrid, Stack, Tabs, Text } from "@chakra-ui/react";
import { ListRow, ScrollArea, SegmentedControl, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { ArrowRight, CheckCircle2, ChevronRight, Circle, CircleDashed, CircleDot } from "lucide-react";
import { useRef, useState } from "react";
import { ContributionFoldouts, Keys, type LayoutProps } from "./extension-contributions";
import { access, groups, shortcuts } from "./planner";

const columns = [
  {
    title: "To do",
    icon: CircleDashed,
    color: "fg.muted",
    tickets: [
      { id: "PS-42", title: "Write welcome email", tag: "Content" },
      { id: "PS-45", title: "Update app icons", tag: "Design" },
    ],
  },
  {
    title: "In progress",
    icon: CircleDot,
    color: "fg.warning",
    tickets: [
      { id: "PS-39", title: "Design sign-in flow", tag: "Design" },
      { id: "PS-38", title: "Add shortcuts", tag: "Feature" },
    ],
  },
  {
    title: "Done",
    icon: CheckCircle2,
    color: "fg.success",
    tickets: [{ id: "PS-36", title: "Fix menu focus", tag: "Bug" }],
  },
];

const PlannerPreview = (props: { narrow: boolean }) => {
  const [view, setView] = useState("board");
  const board = view === "board" && !props.narrow;
  return (
    <Stack gap="md" minW="0" flex="1">
      <HStack justify="space-between">
        <Text as="h2" textStyle="label/L/medium">
          Preview
        </Text>
        {!props.narrow && (
          <SegmentedControl
            aria-label="Preview layout"
            value={view}
            onValueChange={setView}
            options={[
              { value: "board", label: "Board" },
              { value: "list", label: "List" },
            ]}
          />
        )}
      </HStack>
      <Box bg="bg.muted" p="md" borderRadius="sm">
        <SimpleGrid columns={board ? 3 : 1} gap="sm">
          {columns.map((column) => (
            <Stack key={column.title} gap="xs" minW="0">
              <HStack gap="xs" py="2xs">
                <Icon as={column.icon} color={column.color} boxSize="3.5" />
                <Text textStyle="label/S/medium">{column.title}</Text>
                <Text textStyle="label/XS" color="fg.muted">
                  {column.tickets.length}
                </Text>
              </HStack>
              {column.tickets.map((ticket) => (
                <SimpleCard key={ticket.id}>
                  <SimpleCardBody p="sm">
                    <Flex direction={board ? "column" : "row"} align={board ? "start" : "center"} gap="xs" wrap="wrap">
                      <Text textStyle="label/XS" color="fg.muted">
                        {ticket.id}
                      </Text>
                      <Text textStyle="label/S/medium" flex="1" minH={board ? "10" : undefined}>
                        {ticket.title}
                      </Text>
                      <Badge variant="chip" size="sm">
                        <Icon as={Circle} boxSize="2" color={column.color} />
                        {ticket.tag}
                      </Badge>
                    </Flex>
                  </SimpleCardBody>
                </SimpleCard>
              ))}
            </Stack>
          ))}
        </SimpleGrid>
      </Box>
    </Stack>
  );
};

const overview = "Overview";
const contributions = "Contributions";

export const PreviewTabs = (props: LayoutProps) => {
  const { narrow, source } = props;
  const [tab, setTab] = useState(overview);
  const [selected, setSelected] = useState("Views");
  const contributionsTab = useRef<HTMLButtonElement>(null);
  const inspect = (category: string) => {
    setSelected(category);
    setTab(contributions);
    contributionsTab.current?.focus();
  };
  return (
    <Tabs.Root
      value={tab}
      onValueChange={(event) => setTab(event.value)}
      size={narrow ? "sm" : "md"}
      tray
      display="flex"
      flexDirection="column"
      flex="1"
      minH="0"
      lazyMount
      unmountOnExit
    >
      <Tabs.List>
        <Tabs.Trigger value={overview}>{overview}</Tabs.Trigger>
        <Tabs.Trigger ref={contributionsTab} value={contributions}>
          {contributions}
        </Tabs.Trigger>
        <Tabs.Trigger value="access">{access}</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value={overview} flex="1" minH="0" p="0">
        <ScrollArea h="full">
          <Stack direction={narrow ? "column" : "row"} gap="xl" p={narrow ? "md" : "xl"}>
            <PlannerPreview narrow={narrow} />
            <Stack gap="lg" w={narrow ? "full" : "64"}>
              <Stack gap="xs">
                <Text as="h2" textStyle="label/L/medium" py="2xs">
                  What’s included
                </Text>
                {groups.map((group) => (
                  <ListRow
                    role="button"
                    key={group.label}
                    icon={<group.icon />}
                    label={group.label}
                    endContent={
                      <HStack gap="xs">
                        <Text textStyle="label/XS" color="fg.muted">
                          {group.rows.length}
                        </Text>
                        <Icon as={ChevronRight} boxSize="3.5" />
                      </HStack>
                    }
                    onActivate={() => inspect(group.label)}
                  />
                ))}
              </Stack>
              <Stack gap="sm">
                <Text as="h2" textStyle="label/L/medium">
                  Quick shortcuts
                </Text>
                {shortcuts.slice(0, 2).map((row) => (
                  <HStack key={row.id} justify="space-between">
                    <Text textStyle="label/S/regular">{row.title}</Text>
                    {row.keys && <Keys keys={row.keys} />}
                  </HStack>
                ))}
                <Button size="xs" variant="ghost" alignSelf="start" onClick={() => inspect("Keyboard shortcuts")}>
                  All shortcuts <ArrowRight />
                </Button>
              </Stack>
            </Stack>
          </Stack>
        </ScrollArea>
      </Tabs.Content>
      <Tabs.Content value={contributions} flex="1" minH="0" p="0">
        <Stack h="full">
          <ContributionFoldouts source={null} narrow={narrow} selected={selected} />
        </Stack>
      </Tabs.Content>
      <Tabs.Content value="access" flex="1" minH="0" p="0">
        <ScrollArea h="full">{source}</ScrollArea>
      </Tabs.Content>
    </Tabs.Root>
  );
};
