import { Box, HStack, Input, Tabs, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import type { Person, projects as projectFixture } from "./fixtures";
import { ManagedExtensionRows } from "./managed-extensions";
import { TeamPeople } from "./team-members";
import { TeamProjectRows } from "./team-projects";

interface TeamContentProps {
  owner: boolean;
  userId: string;
  state: string;
  people: Person[];
  projects: typeof projectFixture;
  remove: (id: string) => void;
  change: (id: string, userIds: string[]) => void;
  openDialog: (value: string) => void;
}
export const TeamContent = ({
  owner,
  userId,
  state,
  people,
  projects,
  remove,
  change,
  openDialog,
}: TeamContentProps) => {
  const [tab, setTab] = useState("members");
  const [query, setQuery] = useState("");
  const [recovered, setRecovered] = useState(false);
  const error = state === "error" && !recovered;
  const loading = state === "loading" && !recovered;
  const title = { members: "Members", projects: "Projects", managed: "Managed extensions" }[tab];
  const count = tab === "members" ? people.length : projects.length;
  const action = () => openDialog(tab === "members" ? "invite" : "project");
  return (
    <Tabs.Root
      value={tab}
      onValueChange={({ value }) => {
        setTab(value);
        setQuery("");
      }}
      size="sm"
      display="flex"
      flexDirection="column"
      flex="1"
      minH="0"
      gap="0"
    >
      <Tabs.List mx="lg" mt="md" flexShrink="0">
        <Tabs.Trigger value="members">Members</Tabs.Trigger>
        <Tabs.Trigger value="projects">Projects</Tabs.Trigger>
        <Tabs.Trigger value="managed">Managed extensions</Tabs.Trigger>
      </Tabs.List>
      <HStack px="lg" py="lg" justify="space-between" gap="md" flexWrap="wrap" flexShrink="0">
        <HStack gap="sm">
          <Text as="h2" textStyle="label/L/medium">
            {title}
          </Text>
          {tab !== "managed" && (
            <Text color="fg.muted" textStyle="label/S/regular">
              {count}
            </Text>
          )}
        </HStack>
        <HStack gap="sm" flexWrap="wrap">
          <Input
            aria-label={`Search ${title?.toLowerCase()}`}
            placeholder={`Search ${title?.toLowerCase()}…`}
            size="sm"
            w="48"
            maxW="full"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {owner && tab !== "managed" && (
            <Button size="sm" variant="primary" onClick={action}>
              <CloudIcon name="plus" />
              {tab === "members" ? "Invite member" : "Create project"}
            </Button>
          )}
        </HStack>
      </HStack>
      <ScrollArea flex="1" minH="0">
        <Box px="lg" pb="lg">
          {error || loading ? (
            <EmptyState
              title={error ? `Couldn't load ${title?.toLowerCase()}` : `Loading ${title?.toLowerCase()}…`}
              description={
                error
                  ? "Check your connection and try again."
                  : "Your team controls stay available while this list loads."
              }
            >
              <Button size="sm" variant="outline" onClick={() => setRecovered(true)}>
                {error ? "Retry" : "Finish preview loading"}
              </Button>
            </EmptyState>
          ) : (
            <>
              <Tabs.Content value="members" p="0">
                <TeamPeople userId={userId} people={people} owner={owner} query={query} remove={(id) => remove(id)} />
              </Tabs.Content>
              <Tabs.Content value="projects" p="0">
                <TeamProjectRows
                  rows={projects}
                  people={people}
                  query={query}
                  change={(id, userIds) => change(id, userIds)}
                />
              </Tabs.Content>
              <Tabs.Content value="managed" p="0">
                <ManagedExtensionRows owner={owner} query={query} />
              </Tabs.Content>
            </>
          )}
        </Box>
      </ScrollArea>
    </Tabs.Root>
  );
};
