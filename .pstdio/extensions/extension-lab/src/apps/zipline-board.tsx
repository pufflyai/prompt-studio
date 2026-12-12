import { Box, Button, HStack, Input, InputGroup, Tabs, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { KanbanRenderer } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { ziplineAttributes, ziplineStatuses } from "./zipline-attributes";
import { ZiplineDashboard } from "./zipline-dashboard";
import { allZiplineIssues, openZiplineIssue } from "./zipline-issues";
import { NewIssueDialog } from "./zipline-new-issue";
import { ziplineStore } from "./zipline-state";

const ReleaseTabs = () => (
  <Tabs.List aria-label="Release views">
    <Tabs.Trigger value="issues">
      <ExampleIcon name="CircleDot" size={14} /> Issues
    </Tabs.Trigger>
    <Tabs.Trigger value="dashboard">
      <ExampleIcon name="ChartNoAxesColumn" size={14} /> Dashboard
    </Tabs.Trigger>
  </Tabs.List>
);

export const ReleaseBoard = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(ziplineStore);
  const [tab, setTab] = useState("issues");
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const selectedId = usePageSelection(input.host) ?? input.resource?.id;
  const issues = allZiplineIssues(state);
  const search = query.trim().toLowerCase();
  // The board's search and filters live inside the shared kanban, so the dashboard keeps its own search.
  const found = issues.filter((issue) =>
    [issue.id, issue.title, issue.assignee, issue.team].join(" ").toLowerCase().includes(search),
  );
  const rows = issues.map((issue) => ({
    id: issue.id,
    title: issue.title,
    attributes: {
      id: issue.id,
      status: issue.status,
      priority: issue.priority,
      team: issue.team,
      assignee: issue.assignee,
    },
  }));
  return (
    <Tabs.Root
      value={tab}
      onValueChange={({ value }) => setTab(value)}
      lazyMount
      variant="subtle"
      size="sm"
      h="full"
      display="flex"
      flexDirection="column"
      p={{ base: "sm", md: "8" }}
      fontFamily="heading"
    >
      <HStack justify="space-between" flexWrap="wrap" gap="sm" pt="2xs" pb={{ base: "lg", md: "7" }} flexShrink={0}>
        <Text as="h1" fontSize={{ base: "4xl", md: "6xl" }} fontWeight="bold" lineHeight="1" letterSpacing="tighter">
          {tab === "dashboard" ? "Release dashboard" : "Release board"}
        </Text>
        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
          <ExampleIcon name="Plus" /> New issue
        </Button>
      </HStack>
      <HStack h="view-bar" flexShrink={0} px="xs" gap="sm" borderBottomWidth="1px" borderColor="border.subtle">
        <ReleaseTabs />
        {tab === "dashboard" ? (
          <>
            <Box flex="1" />
            <Text fontSize="xs" color="fg.muted" aria-live="polite">
              {found.length} of {issues.length}
            </Text>
            <InputGroup maxW="56" startElement={<ExampleIcon name="Search" size={14} color="fg.muted" />}>
              <Input
                aria-label="Find issue"
                placeholder="Find issue"
                size="xs"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </InputGroup>
          </>
        ) : null}
      </HStack>
      <Tabs.Content value="issues" flex="1" minH="0" p="0">
        <KanbanRenderer
          storageKey="zipline-release-board"
          itemLabel="Issue"
          rows={rows}
          attributes={ziplineAttributes}
          selectedRowId={selectedId ?? null}
          defaultSettings={{
            viewMode: "board",
            columnGrouping: "status",
            rowGrouping: "none",
            displayProperties: ["priority", "assignee"],
          }}
          emptyTitle="No matching issues"
          onRowClick={(row) => void openZiplineIssue(input.host, row.id)}
          onAttributeChange={(rowId, attributeId, value) => {
            const status = ziplineStatuses.find((item) => item === value);
            if (attributeId !== "status" || !status) throw new Error("Unknown issue status");
            return ziplineStore.setState((current) => ({
              ...current,
              statuses: { ...current.statuses, [rowId]: status },
            }));
          }}
        />
      </Tabs.Content>
      <Tabs.Content value="dashboard" flex="1" minH="0" p="0" overflowY="auto">
        {found.length ? (
          <ZiplineDashboard issues={found} onOpen={(issue) => void openZiplineIssue(input.host, issue.id)} />
        ) : (
          <EmptyState title="No matching issues">
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </EmptyState>
        )}
      </Tabs.Content>
      <NewIssueDialog host={input.host} open={creating} onOpenChange={setCreating} />
    </Tabs.Root>
  );
};
