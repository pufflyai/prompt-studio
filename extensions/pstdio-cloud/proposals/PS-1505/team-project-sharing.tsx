import { Avatar, HStack, Text, VisuallyHidden } from "@chakra-ui/react";
import { Palette } from "@pstdio/ui";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import type { Person, projects } from "./fixtures";

interface TeamProjectSharingProps {
  project: (typeof projects)[number];
  people: Person[];
  close: () => void;
  change: (id: string, userIds: string[]) => void;
}
export const TeamProjectSharing = ({ project, people, close, change }: TeamProjectSharingProps) => (
  <Palette
    open
    label={`Project access: ${project.name}`}
    placeholder="Search members…"
    inputIcon={<CloudIcon name="search" />}
    emptyLabel="No members found."
    onClose={close}
    footerStart={
      <Text textStyle="label/S/regular" color="fg.muted" truncate>
        {project.name}
      </Text>
    }
    footerEnd={
      <Button size="xs" variant="ghost" onClick={close}>
        Done
      </Button>
    }
    entries={people.map((person) => ({
      id: person.userId,
      searchText: `${person.name} ${person.handle}`,
      icon: (
        <Avatar.Root size="2xs">
          <Avatar.Fallback name={person.name} />
        </Avatar.Root>
      ),
      label: (
        <HStack gap="sm" minW="0">
          <Text truncate>{person.name}</Text>
          <Text color="fg.muted" textStyle="label/XS" truncate>
            @{person.handle}
          </Text>
          <VisuallyHidden>{project.userIds.includes(person.userId) ? "Has access" : "No access"}</VisuallyHidden>
        </HStack>
      ),
      isSelected: project.userIds.includes(person.userId),
      endContent:
        person.role === "owner" ? (
          <HStack gap="xs" color="fg.muted">
            <Text textStyle="label/XS">Owner</Text>
            <CloudIcon name="lock" compact />
          </HStack>
        ) : undefined,
      onActivate: () => {
        if (person.role === "owner") return;
        const granted = project.userIds.includes(person.userId);
        change(
          project.id,
          granted ? project.userIds.filter((id) => id !== person.userId) : [...project.userIds, person.userId],
        );
      },
    }))}
  />
);
