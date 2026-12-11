import { Box, Button, HStack, Progress, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";
import { ziplineStatuses } from "./zipline-attributes";
import type { ZiplineIssue } from "./zipline-data";

const Meter = (props: { label: string; value: number }) => (
  <Progress.Root aria-label={props.label} value={props.value} size="sm" colorPalette="gray">
    <Progress.Track>
      <Progress.Range bg="border.accent" />
    </Progress.Track>
  </Progress.Root>
);

const sectionProps = {
  as: "section",
  minW: "0",
  gap: "sm",
  p: { base: "md", md: "7" },
  borderWidth: "1px",
  borderColor: "border.subtle",
  borderRadius: "xs",
} as const;

interface ZiplineDashboardProps {
  issues: ZiplineIssue[];
  onOpen(issue: ZiplineIssue): void;
}

export const ZiplineDashboard = (props: ZiplineDashboardProps) => {
  const { issues, onOpen } = props;
  const open = issues.filter((issue) => issue.status !== "Done");
  const complete = issues.length - open.length;
  const percent = issues.length ? Math.round((100 * complete) / issues.length) : 0;
  const owners = [...new Set(open.map((issue) => issue.assignee))]
    .map((owner) => ({ owner, count: open.filter((issue) => issue.assignee === owner).length }))
    .sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner));
  const priority = open.filter((issue) => issue.priority === "High");
  return (
    <SimpleGrid columns={{ base: 1, md: 2 }} gap="md" pt="md">
      <Stack {...sectionProps} aria-label="Release progress" bg="bg.accent-subtle">
        <Text as="h2" fontSize="lg" fontWeight="semibold">
          Release progress
        </Text>
        <Text fontSize={{ base: "5xl", md: "6xl" }} fontWeight="bold" lineHeight="1.2" letterSpacing="tighter">
          {percent}
          <Text as="small" fontSize="0.48em">
            %
          </Text>
        </Text>
        <Meter label="Release completion" value={percent} />
        <Text color="fg.muted">
          {complete} of {issues.length} complete
        </Text>
        <HStack as="dl" gap="lg" flexWrap="wrap" mt="md">
          {ziplineStatuses.map((status) => (
            <Box key={status}>
              <Text as="dt" fontSize="xs" color="fg.muted">
                {status}
              </Text>
              <Text as="dd" fontSize="2xl" fontVariantNumeric="tabular-nums">
                {issues.filter((issue) => issue.status === status).length}
              </Text>
            </Box>
          ))}
        </HStack>
      </Stack>
      <Stack {...sectionProps} aria-label="Open by assignee">
        <Text as="h2" fontSize="lg" fontWeight="semibold">
          Open by assignee
        </Text>
        {owners.map(({ owner, count }) => (
          <Stack key={owner} gap="2xs" mt="xs">
            <HStack justify="space-between">
              <Text>{owner}</Text>
              <Text fontWeight="bold">{count}</Text>
            </HStack>
            <Meter label={`Share of open issues for ${owner}`} value={(100 * count) / open.length} />
          </Stack>
        ))}
        {!open.length && <Text color="fg.muted">No open issues.</Text>}
      </Stack>
      <Stack {...sectionProps} aria-label="High priority" gridColumn="1 / -1">
        <Text as="h2" fontSize="lg" fontWeight="semibold" mb="xs">
          High priority
        </Text>
        {priority.map((issue) => (
          <Button
            key={issue.id}
            variant="ghost"
            w="full"
            minH="9"
            justifyContent="flex-start"
            gap="compact"
            onClick={() => onOpen(issue)}
          >
            <Text as="small" fontFamily="mono" color="fg.muted">
              {issue.id}
            </Text>
            <Text as="strong" truncate>
              {issue.title}
            </Text>
            <Text as="span" ms="auto" color="fg.muted" fontWeight="normal" hideBelow="sm">
              {issue.assignee}
            </Text>
            <ExampleIcon name="ArrowUpRight" size={14} />
          </Button>
        ))}
        {!priority.length && <Text color="fg.muted">No open high-priority issues.</Text>}
      </Stack>
    </SimpleGrid>
  );
};
