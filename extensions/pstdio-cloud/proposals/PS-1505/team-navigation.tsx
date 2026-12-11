import { HStack, Text } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";

interface TeamNavigationProps {
  owner: boolean;
  teamSelected: boolean;
  teamName: string;
  openDialog: (value: string) => void;
}
export const TeamNavigation = ({ owner, teamSelected, teamName, openDialog }: TeamNavigationProps) => (
  <HStack
    as="header"
    px="md"
    py="sm"
    gap="sm"
    minW="0"
    flexShrink="0"
    borderBottomWidth="1px"
    borderColor="border.subtle"
  >
    <HStack flex="1" minW="0">
      {teamSelected ? (
        <SearchableMenu
          trigger={
            <Button size="sm" variant="ghost" minW="0" maxW="full" aria-label={`Choose team: ${teamName}`}>
              <Text textStyle="label/M/medium" truncate>
                {teamName}
              </Text>
              <CloudIcon name="chevron-down" />
            </Button>
          }
          searchPlaceholder="Search teams"
          emptyState="No teams"
          showSearch={false}
          items={[{ id: "studio", label: teamName, isSelected: true, onSelect: () => {} }]}
        />
      ) : (
        <Text textStyle="label/M/medium">Teams</Text>
      )}
    </HStack>
    <HStack gap="xs" flexShrink="0">
      {owner && teamSelected && (
        <Button size="2xs" variant="primary" onClick={() => openDialog("invite")}>
          <CloudIcon name="plus" />
          Invite members
        </Button>
      )}
      <SearchableMenu
        trigger={
          <Button size="sm" variant="ghost" aria-label="Team options">
            <CloudIcon name="ellipsis" />
          </Button>
        }
        searchPlaceholder="Find action"
        emptyState="No actions"
        showSearch={false}
        items={[
          { id: "create", label: "Create team…", onSelect: () => openDialog("create") },
          { id: "join", label: "Join team…", onSelect: () => openDialog("join") },
          ...(!owner && teamSelected
            ? [{ id: "leave", label: "Leave team…", onSelect: () => openDialog("leave") }]
            : []),
        ]}
      />
    </HStack>
  </HStack>
);
