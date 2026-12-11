import { Tabs } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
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
  const [recovered, setRecovered] = useState(false);
  const error = state === "error" && !recovered;
  const loading = state === "loading" && !recovered;
  return (
    <Tabs.Root
      value={tab}
      onValueChange={({ value }) => setTab(value)}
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
            <TeamPeople
              userId={userId}
              people={people}
              owner={owner}
              remove={remove}
              actions={
                owner && (
                  <Button size="2xs" variant="primary" onClick={() => openDialog("invite")}>
                    <CloudIcon name="plus" />
                    Invite member
                  </Button>
                )
              }
            />
          </Tabs.Content>
          <Tabs.Content value="projects" p="0" flex="1" minH="0" h="full">
            <TeamProjectRows
              rows={projects}
              people={people}
              userId={userId}
              change={change}
              actions={
                owner && (
                  <Button size="2xs" variant="primary" onClick={() => openDialog("project")}>
                    <CloudIcon name="plus" />
                    Create project
                  </Button>
                )
              }
            />
          </Tabs.Content>
          <Tabs.Content value="managed" p="0" flex="1" minH="0" h="full">
            <ManagedExtensionRows owner={owner} />
          </Tabs.Content>
        </>
      )}
    </Tabs.Root>
  );
};
