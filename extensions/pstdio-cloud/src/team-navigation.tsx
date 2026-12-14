import { HStack, Tabs, Text } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import type { ReactNode } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";
import { useTeamAdministration } from "./team-administration";

export type TeamTab = "members" | "managed" | "projects";
export const TeamHeader = ({ selection, actions }: { selection?: ReactNode; actions: ReactNode }) => {
  const { t } = useCloudContext();
  return (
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
        {selection ?? <Text textStyle="label/M/medium">{t("teams.settings", "Teams")}</Text>}
      </HStack>
      {actions}
    </HStack>
  );
};
export const TeamControls = ({ enroll }: { enroll: (mode: "create" | "join") => void }) => {
  const { t } = useCloudContext();
  const admin = useTeamAdministration();
  return (
    <HStack gap="xs" flexShrink="0">
      {admin?.team.role === "owner" && (
        <Button size="2xs" variant="primary" disabled={admin.busy || !admin.members} onClick={admin.invite}>
          <CloudIcon name="plus" />
          {t("members.invitePlural", "Invite members")}
        </Button>
      )}
      <SearchableMenu
        trigger={
          <Button size="sm" variant="ghost" aria-label={t("teams.options", "Team options")}>
            <CloudIcon name="ellipsis" />
          </Button>
        }
        showSearch={false}
        searchPlaceholder={t("teams.findAction", "Find action")}
        emptyState={t("teams.noActions", "No actions")}
        items={[
          { id: "create", label: t("teams.createAction", "Create team…"), onSelect: () => enroll("create") },
          { id: "join", label: t("teams.joinAction", "Join team…"), onSelect: () => enroll("join") },
          ...(admin ? [{ id: "manage", label: t("teams.actions", "Team actions"), onSelect: admin.manage }] : []),
          ...(admin?.team.role === "member"
            ? [
                {
                  id: "leave",
                  label: t("members.leaveAction", "Leave team…"),
                  isDisabled: admin.busy,
                  onSelect: admin.leave,
                },
              ]
            : []),
        ]}
      />
    </HStack>
  );
};
export const TeamNavigation = ({
  query,
  onSearch,
  managedExtensionsEnabled,
}: {
  managedExtensionsEnabled: boolean;
  query: string;
  onSearch: (value: string) => void;
}) => {
  const { t } = useCloudContext();
  return (
    <HStack px="md" gap="sm" minW="0" flexShrink="0" borderBottomWidth="1px" borderColor="border.subtle">
      <Tabs.List flex="1" minW="0">
        <Tabs.Trigger value="members">{t("members.title", "Members")}</Tabs.Trigger>
        <Tabs.Trigger value="projects">{t("projects.title", "Projects")}</Tabs.Trigger>
        {managedExtensionsEnabled && (
          <Tabs.Trigger value="managed">{t("managed.tab", "Managed Extensions")}</Tabs.Trigger>
        )}
      </Tabs.List>
      <ViewSearchField value={query} onValueChange={onSearch} />
    </HStack>
  );
};
