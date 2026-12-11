import { HStack, Stack, Text } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import { TeamPicker } from "../../src/team-picker";

interface TeamNavigationProps {
  owner: boolean;
  teamSelected: boolean;
  teamName: string;
  openDialog: (value: string) => void;
}
export const TeamNavigation = ({ owner, teamSelected, teamName, openDialog }: TeamNavigationProps) => (
  <Stack as="header" px="lg" pt="lg" gap="md" flexShrink="0">
    <HStack gap="sm" color="fg.muted" textStyle="label/S/regular">
      <Text>Cloud</Text>
      <CloudIcon name="chevron-right" />
      <Text>Teams</Text>
    </HStack>
    <HStack justify="space-between" gap="sm" flexWrap="wrap">
      <HStack gap="sm" minW="0">
        {teamSelected ? (
          <TeamPicker
            teams={[
              {
                accountId: "studio",
                name: teamName,
                role: owner ? "owner" : "member",
                features: { relay: true },
              },
            ]}
            selected="studio"
            onSelect={() => {}}
          />
        ) : (
          <Text textStyle="heading/S">Teams</Text>
        )}
        {teamSelected && (
          <Text color="fg.muted" textStyle="label/S/regular">
            {owner ? "Owner" : "Member"}
          </Text>
        )}
      </HStack>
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
  </Stack>
);
