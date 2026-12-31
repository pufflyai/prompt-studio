import { Badge, Box, Button, Flex, Heading, Icon, IconButton, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { ScrollArea, SegmentedControl } from "@pstdio/ui";
import { Cloud, Columns3, List, PanelsTopLeft, Puzzle, SquareKanban } from "lucide-react";
import { useState } from "react";
import { type Area, areas, roadmap, type Stage, stages } from "../../content/roadmap";
import { Scenery } from "./roadmap-art";

const areaIcons = {
  Workbench: [PanelsTopLeft, "sapphire"],
  Planner: [SquareKanban, "purple"],
  Cloud: [Cloud, "blue"],
  Extensions: [Puzzle, "orange"],
} as const;

export function AreaLabel({ area }: { area: Area }) {
  const [Glyph, hue] = areaIcons[area];
  return (
    <Flex align="center" gap="2xs" fontFamily="label" fontSize="sm" fontWeight="medium" color="fg.muted">
      <Icon as={Glyph} boxSize="icon-xs" color={{ base: `${hue}.600`, _dark: `${hue}.300` }} />
      {area}
    </Flex>
  );
}

function Banner({ stage, count }: { stage: Stage; count: number }) {
  return (
    <Flex
      rounded="md"
      overflow="hidden"
      position="relative"
      align="center"
      gap="xs"
      px="lg"
      color="blacks.900"
      aspectRatio={3}
    >
      <Box position="absolute" inset="0">
        <Scenery stage={stage} />
      </Box>
      <Heading
        as="h2"
        position="relative"
        fontFamily="heading"
        fontSize="3.5xl"
        fontWeight="semibold"
        letterSpacing="tight"
      >
        {stage}
      </Heading>
      <Badge position="relative" bg="whiteAlpha.700" size="md" color="blacks.700">
        {count}
      </Badge>
    </Flex>
  );
}

export function RoadmapView() {
  const [filter, setFilter] = useState("All areas");
  const [rows, setRows] = useState(false);
  const filters = ["All areas", ...areas].map((label) => ({ label, value: label }));
  return (
    <Stack h="full" minH="0" gap="0">
      <Stack gap="xs" px={{ base: "md", md: "xl" }} py="lg">
        <Heading as="h1" textStyle="heading/M">
          Product roadmap
        </Heading>
        <Text color="fg.muted">What we’re building and exploring next. Priorities may change.</Text>
      </Stack>

      <Flex gap="sm" align="center" wrap="wrap" justify="space-between" pb="lg" px={{ base: "md", md: "xl" }}>
        <Flex display={{ base: "none", sm: "flex" }}>
          <SegmentedControl options={filters} value={filter} onValueChange={setFilter} aria-label="Product area" />
        </Flex>
        <Flex display={{ base: "flex", sm: "none" }} wrap="wrap" gap="2xs">
          {filters.map(({ label }) => (
            <Button
              key={label}
              size="xs"
              variant="ghost"
              aria-pressed={filter === label}
              onClick={() => setFilter(label)}
            >
              {label}
            </Button>
          ))}
        </Flex>
        <Flex gap="2xs" align="center">
          <IconButton
            title="Board"
            aria-label="Board"
            variant="ghost"
            aria-pressed={!rows}
            onClick={() => setRows(false)}
          >
            <Columns3 />
          </IconButton>
          <IconButton title="List" aria-label="List" variant="ghost" aria-pressed={rows} onClick={() => setRows(true)}>
            <List />
          </IconButton>
        </Flex>
      </Flex>

      <ScrollArea flex="1" minH="0" key={filter}>
        <SimpleGrid columns={rows ? 1 : { base: 1, lg: 3 }} gap="md" px={{ base: "md", md: "xl" }} pb="xl">
          {stages.map((stage) => {
            const entries = roadmap.filter(
              (item) => item.stage === stage && (filter === "All areas" || item.area === filter),
            );
            return (
              <Stack as="section" key={stage} gap="sm" minW="0">
                {rows ? (
                  <Heading as="h2" textStyle="heading/S">
                    {stage} · {entries.length}
                  </Heading>
                ) : (
                  <Banner stage={stage} count={entries.length} />
                )}
                {entries.map((item) => (
                  <Stack key={item.title} gap="xs" p="md" borderWidth="1px" borderColor="border" rounded="md">
                    <AreaLabel area={item.area} />
                    <Heading as="h3" textStyle="label/L/medium">
                      {item.title}
                    </Heading>
                    <Text color="fg.muted" textStyle="paragraph/M/regular">
                      {item.summary}
                    </Text>
                  </Stack>
                ))}
                {!entries.length && (
                  <Text p="sm" color="fg.muted">
                    No items in this area
                  </Text>
                )}
              </Stack>
            );
          })}
        </SimpleGrid>
      </ScrollArea>
    </Stack>
  );
}
