import { HStack, Tabs } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import { useState } from "react";
import { Button } from "../../src/button";
import type { Person, projects as projectFixture } from "./fixtures";
import { ManagedExtensionRows } from "./managed-extensions";
import { TeamPeople } from "./team-members";
import { TeamProjectRows } from "./team-projects";
import { TeamTableSearch } from "./team-table";

interface TeamContentProps {
  owner: boolean;
  userId: string;
  state: string;
  people: Person[];
  projects: typeof projectFixture;
  remove: (id: string) => void;
  change: (id: string, userIds: string[]) => void;
}
export const TeamContent = ({ owner, userId, state, people, projects, remove, change }: TeamContentProps) => {
  const [tab, setTab] = useState("members");
  const [query, setQuery] = useState("");
  const [recovered, setRecovered] = useState(false);
  const error = state === "error" && !recovered;
  const loading = state === "loading" && !recovered;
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
      <HStack px="md" gap="sm" minW="0" flexShrink="0" borderBottomWidth="1px" borderColor="border.subtle">
        <Tabs.List flex="1" minW="0">
          <Tabs.Trigger value="members">Members</Tabs.Trigger>
          <Tabs.Trigger value="projects">Projects</Tabs.Trigger>
          <Tabs.Trigger value="managed">Managed Extensions</Tabs.Trigger>
        </Tabs.List>
        <ViewSearchField value={query} onValueChange={setQuery} />
      </HStack>
      <TeamTableSearch value={{ value: query, onValueChange: setQuery }}>
        {error || loading ? (
          <EmptyState
            title={error ? "Couldn't load this team" : "Loading…"}
            description={error ? "Check your connection and try again." : undefined}
          >
            <Button size="sm" variant="outline" onClick={() => setRecovered(true)}>
              {error ? "Retry" : "Finish preview loading"}
            </Button>
          </EmptyState>
        ) : (
          <>
            <Tabs.Content value="members" p="0" flex="1" minH="0" h="full">
              <TeamPeople userId={userId} people={people} owner={owner} remove={remove} />
            </Tabs.Content>
            <Tabs.Content value="projects" p="0" flex="1" minH="0" h="full">
              <TeamProjectRows rows={projects} people={people} change={change} />
            </Tabs.Content>
            <Tabs.Content value="managed" p="0" flex="1" minH="0" h="full">
              <ManagedExtensionRows owner={owner} />
            </Tabs.Content>
          </>
        )}
      </TeamTableSearch>
    </Tabs.Root>
  );
};
