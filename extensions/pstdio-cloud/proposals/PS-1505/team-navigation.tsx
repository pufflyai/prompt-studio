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
  <HStack as="header" px="lg" pt="lg" gap="sm" flexShrink="0" minW="0" color="fg.muted" textStyle="label/S/regular">
    <Text>Cloud</Text>
    <CloudIcon name="chevron-right" />
    <Text>Teams</Text>
    {teamSelected && (
      <>
        <CloudIcon name="chevron-right" />
        <SearchableMenu
          trigger={
            <Button size="sm" variant="ghost" minW="0" maxW="full" aria-label={`Choose team: ${teamName}`}>
              <Text truncate>{teamName}</Text>
              <CloudIcon name="chevron-down" />
            </Button>
          }
          searchPlaceholder="Search teams"
          emptyState="No teams"
          showSearch={false}
          items={[
            { id: "studio", label: teamName, isSelected: true, onSelect: () => {} },
            { id: "create", label: "Create team…", onSelect: () => openDialog("create") },
            { id: "join", label: "Join team…", onSelect: () => openDialog("join") },
            ...(!owner ? [{ id: "leave", label: "Leave team…", onSelect: () => openDialog("leave") }] : []),
          ]}
        />
      </>
    )}
  </HStack>
);
