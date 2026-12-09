import { Button, HStack, Input, Progress, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { useExampleStore } from "../example-store";
import type { ExampleViewInput } from "../view-context";
import { allZiplineIssues, ziplineStore } from "./zipline-state";

export const ZiplineDashboard = (props: { input: ExampleViewInput }) => {
  const state = useExampleStore(ziplineStore);
  const [query, setQuery] = useState("");
  const issues = allZiplineIssues(state).filter((issue) =>
    [issue.id, issue.title, issue.assignee, issue.team].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const open = issues.filter((issue) => issue.status !== "Done");
  const complete = issues.length - open.length;
  const percent = issues.length ? Math.round((100 * complete) / issues.length) : 0;
  const owners = [...new Set(open.map((issue) => issue.assignee))]
    .map((owner) => ({ owner, count: open.filter((issue) => issue.assignee === owner).length }))
    .sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner));
  const priority = open.filter((issue) => issue.priority === "High");
  return (
    <Stack h="full" minH="0" gap="0">
      <Stack gap="sm" p="lg" flexShrink={0}>
        <Text as="h1" textStyle="heading/L/semibold">
          Release dashboard
        </Text>
        <Input
          aria-label="Find issue"
          placeholder="Find issue"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </Stack>
      <ScrollArea flex="1" minH="0">
        <Stack gap="lg" p="lg">
          {!issues.length ? (
            <EmptyState title="No matching issues" />
          ) : (
            <>
              <SimpleGrid columns={{ base: 1, md: 2 }} gap="lg">
                <Stack
                  as="section"
                  aria-label="Release progress"
                  p="lg"
                  borderWidth="1px"
                  borderColor="border"
                  gap="md"
                >
                  <Text as="h2" textStyle="heading/S/semibold">
                    Release progress
                  </Text>
                  <Text textStyle="display/XL/semibold">{percent}%</Text>
                  <Progress.Root value={percent}>
                    <Progress.Label>Release completion</Progress.Label>
                    <Progress.Track>
                      <Progress.Range />
                    </Progress.Track>
                  </Progress.Root>
                  <Text>
                    {complete} of {issues.length} complete
                  </Text>
                  {["Backlog", "In progress", "Done"].map((status) => (
                    <HStack key={status} justify="space-between">
                      <Text>{status}</Text>
                      <Text>{issues.filter((issue) => issue.status === status).length}</Text>
                    </HStack>
                  ))}
                </Stack>
                <Stack
                  as="section"
                  aria-label="Open by assignee"
                  p="lg"
                  borderWidth="1px"
                  borderColor="border"
                  gap="md"
                >
                  <Text as="h2" textStyle="heading/S/semibold">
                    Open by assignee
                  </Text>
                  {owners.map(({ owner, count }) => (
                    <Stack key={owner} gap="xs">
                      <HStack justify="space-between">
                        <Text>{owner}</Text>
                        <Text>{count}</Text>
                      </HStack>
                      <Progress.Root value={(100 * count) / open.length}>
                        <Progress.Label>{owner}</Progress.Label>
                        <Progress.Track>
                          <Progress.Range />
                        </Progress.Track>
                      </Progress.Root>
                    </Stack>
                  ))}
                  {!open.length && <EmptyState title="No open issues." />}
                </Stack>
              </SimpleGrid>
              <Stack as="section" aria-label="High priority" gap="sm">
                <Text as="h2" textStyle="heading/S/semibold">
                  High priority
                </Text>
                {priority.map((issue) => (
                  <Button
                    key={issue.id}
                    variant="ghost"
                    justifyContent="start"
                    onClick={() =>
                      props.input.host.navigate({
                        kind: "page",
                        page: { kind: "page", id: "zipline-resource" },
                        resource: { type: "zipline.issue", id: issue.id, label: issue.title },
                      })
                    }
                  >
                    <Text truncate>{issue.title}</Text>
                    <Text color="fg.muted">{issue.assignee}</Text>
                  </Button>
                ))}
                {!priority.length && <EmptyState title="No open high-priority issues." />}
              </Stack>
            </>
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
