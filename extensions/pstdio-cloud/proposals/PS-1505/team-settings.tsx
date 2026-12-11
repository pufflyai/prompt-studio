import { HStack, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import { projects as initialProjects, members } from "./fixtures";
import { TeamContent } from "./team-content";
import { TeamEnrollment } from "./team-enrollment";
import { InviteMember } from "./team-members";
import { TeamNavigation } from "./team-navigation";
export interface TeamSettingsProps {
  role?: string;
  state?: string;
}
export const TeamSettings = ({ role = "owner", state = "ready" }: TeamSettingsProps) => {
  const [enrollment, setEnrollment] = useState(0);
  const [teamName, setTeamName] = useState("Studio Team");
  const [people, setPeople] = useState(members);
  const [projects, setProjects] = useState(initialProjects);
  const [dialog, setDialog] = useState<string>();
  const [teamSelected, setTeamSelected] = useState(state !== "no-team");
  const [owner, setOwner] = useState(role === "owner");
  const userId = role === "owner" ? "alex" : "morgan";
  return (
    <HStack w="full" h="2xl" maxH="full" align="stretch" gap="0" bg="bg" color="fg" minW="0">
      <Stack
        as="nav"
        aria-label="Settings"
        display={{ base: "none", md: "flex" }}
        w="48"
        flexShrink="0"
        p="md"
        gap="lg"
        borderRightWidth="1px"
        borderColor="border.subtle"
      >
        <Text textStyle="label/L/medium" px="sm">
          Settings
        </Text>
        <Stack gap="xs">
          <Text color="fg.muted" textStyle="label/S/medium" px="sm">
            Cloud
          </Text>
          <Button size="sm" variant="ghost" justifyContent="start" onClick={() => setDialog("cloud")}>
            <CloudIcon name="cloud" />
            Cloud settings
          </Button>
          <Button size="sm" variant="outline" justifyContent="start" aria-current="page">
            <CloudIcon name="users" />
            Teams
          </Button>
        </Stack>
      </Stack>
      <Stack flex="1" minW="0" gap="0">
        <TeamNavigation owner={owner} teamSelected={teamSelected} teamName={teamName} openDialog={setDialog} />
        {teamSelected ? (
          <TeamContent
            key={enrollment}
            owner={owner}
            userId={userId}
            state={state}
            people={people}
            projects={projects}
            openDialog={setDialog}
            remove={(id) => {
              setPeople(people.filter((p) => p.userId !== id));
              setProjects(projects.map((p) => ({ ...p, userIds: p.userIds.filter((userId) => userId !== id) })));
            }}
            change={(id, userIds) => setProjects(projects.map((p) => (p.id === id ? { ...p, userIds } : p)))}
          />
        ) : (
          <EmptyState
            title="Work together in a team"
            description="Share projects and required extensions with the people you work with."
          >
            <HStack>
              <Button size="sm" variant="outline" onClick={() => setDialog("join")}>
                Join team
              </Button>
              <Button size="sm" variant="primary" onClick={() => setDialog("create")}>
                Create team
              </Button>
            </HStack>
          </EmptyState>
        )}
      </Stack>
      {dialog === "invite" ? (
        <InviteMember teamName={teamName} close={() => setDialog(undefined)} />
      ) : (
        dialog && (
          <TeamEnrollment
            mode={dialog}
            teamName={teamName}
            close={() => setDialog(undefined)}
            leave={() => {
              setTeamSelected(false);
              setDialog(undefined);
            }}
            submit={(name) => {
              if (dialog === "project")
                setProjects([...projects, { id: `preview-${projects.length}`, name, userIds: [userId] }]);
              else {
                setEnrollment(enrollment + 1);
                setTeamName(name);
                setTeamSelected(true);
                const creating = dialog === "create";
                setOwner(creating);
                const current = members.find((p) => p.userId === userId)!;
                const joiningOwner = members.find((p) => p.userId !== userId)!;
                setPeople(
                  creating
                    ? [{ ...current, role: "owner" }]
                    : members.map((p) => ({ ...p, role: p.userId === joiningOwner.userId ? "owner" : "member" })),
                );
                setProjects([]);
              }
              setDialog(undefined);
            }}
          />
        )
      )}
    </HStack>
  );
};
