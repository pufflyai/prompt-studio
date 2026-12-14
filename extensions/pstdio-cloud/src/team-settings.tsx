import { Stack, Tabs, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin, TeamAccount } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { EmptyState, SettingsPage } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon } from "./cloud-label";
import { ManagedExtensions } from "./managed-extensions";
import { TeamAdministration } from "./team-administration";
import { TeamEnrollment } from "./team-enrollment";
import { TeamMembers } from "./team-members";
import { TeamControls, TeamHeader, TeamNavigation, type TeamTab } from "./team-navigation";
import { TeamPicker } from "./team-picker";
import { TeamProjects } from "./team-projects";
import { TeamTableSearch } from "./team-table";

interface TeamSettingsProps {
  managedExtensionsEnabled: boolean;
  projectId?: string;
}

export const TeamSettings = (props: TeamSettingsProps) => {
  const { client, t } = useCloudContext();
  const visible = useWebviewVisibility();
  const account = useWebviewCommandQuery(client.account.query({ service: "status" }), visible);
  const login = account.data?.signInRequired ? undefined : account.data?.login;
  if (login && account.data)
    return (
      <SignedInTeamSettings
        {...props}
        account={account.data}
        login={login}
        refresh={account.refresh}
        key={JSON.stringify([login.managerOrigin, login.accountId])}
      />
    );
  return (
    <SettingsPage title={t("teams.settings", "Teams")} icon={<CloudIcon name="users" />}>
      {account.error ? (
        <CloudError
          inline
          message={account.error.message}
          action={
            <Button size="sm" onClick={account.refresh}>
              {t("actions.retry", "Retry")}
            </Button>
          }
        />
      ) : (
        <Text color="fg.muted">
          {account.loading
            ? t("teams.loading", "Loading teams…")
            : t("teams.signIn", "Sign in from Cloud settings to manage your team.")}
        </Text>
      )}
    </SettingsPage>
  );
};

interface SignedInTeamSettingsProps extends TeamSettingsProps {
  account: AccountStatus;
  login: DeviceLogin;
  refresh: () => void;
}

const SignedInTeamSettings = (props: SignedInTeamSettingsProps) => {
  const { projectId, account, login, refresh } = props;
  const { t } = useCloudContext();
  const [selected, select] = useState<string>();

  const [created, setCreated] = useState<TeamAccount>();
  const [enrollment, setEnrollment] = useState<"create" | "join">();
  const listed = account.teamAccounts ?? [];
  const confirmed = created && listed.some((team) => team.accountId === created.accountId);
  if (confirmed) setCreated(undefined);
  const teams = created && !confirmed ? [...listed, created] : listed;
  const preferred = projectId
    ? (account.teamProjectOwners?.[projectId] ?? account.teamProjects?.[projectId])
    : undefined;
  const team =
    teams.find(({ accountId }) => accountId === selected) ??
    teams.find(({ accountId }) => accountId === preferred) ??
    teams[0];
  const actions = <TeamControls enroll={setEnrollment} />;
  const picker = <TeamPicker teams={teams} selected={team?.accountId} onSelect={select} />;
  const key = JSON.stringify([team?.accountId, team?.role]);
  const content = team ? (
    <TeamAdministration key={key} team={team} login={login} refresh={refresh}>
      <SelectedTeam
        managedExtensionsEnabled={props.managedExtensionsEnabled}
        team={team}
        login={login}
        projectId={projectId}
        refresh={refresh}
        selection={picker}
        actions={actions}
      />
    </TeamAdministration>
  ) : (
    <Stack h="full" minH="0" gap="0">
      <TeamHeader actions={actions} />
      <EmptyState
        title={t("teams.none", "No teams")}
        description={t("teams.empty", "Create a team or join with an invite code.")}
      />
    </Stack>
  );
  return (
    <>
      {content}
      {enrollment && (
        <TeamEnrollment
          mode={enrollment}
          login={login}
          close={() => setEnrollment(undefined)}
          created={(team) => {
            setCreated(team);
            select(team.accountId);
            setEnrollment(undefined);
            refresh();
          }}
          joined={(accountId) => {
            select(accountId);
            setEnrollment(undefined);
            refresh();
          }}
        />
      )}
    </>
  );
};

interface SelectedTeamProps extends TeamSettingsProps {
  team: TeamAccount;
  login: DeviceLogin;
  refresh: () => void;
  selection: ReactNode;
  actions: ReactNode;
}
const SelectedTeam = ({
  team,
  login,
  projectId,
  refresh,
  selection,
  actions,
  managedExtensionsEnabled,
}: SelectedTeamProps) => {
  const [tab, setTab] = useState<TeamTab>("members");
  const [query, setQuery] = useState("");
  if (tab === "managed" && !managedExtensionsEnabled) {
    setTab("members");
    setQuery("");
  }
  return (
    <Tabs.Root
      value={tab}
      onValueChange={({ value }) => {
        setTab(value as TeamTab);
        setQuery("");
      }}
      size="sm"
      lazyMount
      h="full"
      minH="0"
      display="flex"
      flexDirection="column"
      gap="0"
    >
      <TeamHeader selection={selection} actions={actions} />
      <TeamNavigation managedExtensionsEnabled={managedExtensionsEnabled} query={query} onSearch={setQuery} />
      <TeamTableSearch value={{ value: query, onValueChange: setQuery }}>
        <Tabs.Content value="members" p="0" flex="1" minH="0" h="full">
          <TeamMembers />
        </Tabs.Content>
        <Tabs.Content value="projects" p="0" flex="1" minH="0" h="full">
          <TeamProjects team={team} login={login} refresh={refresh} />
        </Tabs.Content>
        {managedExtensionsEnabled && (
          <Tabs.Content value="managed" p="0" flex="1" minH="0" h="full">
            <ManagedExtensions team={team} login={login} projectId={projectId} />
          </Tabs.Content>
        )}
      </TeamTableSearch>
    </Tabs.Root>
  );
};
