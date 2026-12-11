import { Stack, Table, Text } from "@chakra-ui/react";
import { commandRef, type DeviceLogin, type TeamAccount, type TeamProjectAccess } from "@pstdio/sdk/extensions";
import { EmptyState, SettingsPage } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon } from "./cloud-label";
import { TeamProjectSharing } from "./team-project-sharing";
import { useTeamQuery } from "./team-query";

const createProject = commandRef<{ teamAccountId: string }, void>({
  extensionId: "pstdio",
  id: "dashboard.createProject",
});

export const TeamProjects = (props: { team: TeamAccount; login: DeviceLogin; refresh: () => void }) => {
  const { team, login, refresh } = props;
  const { client, t } = useCloudContext();
  const projects = useTeamQuery({ op: "projectAccess", accountId: team.accountId }, login);
  const [selected, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const project = projects.data?.find(({ workbenchId }) => workbenchId === selected);
  const create = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await client.navigation.open({
        kind: "command",
        target: { command: createProject, params: { teamAccountId: team.accountId } },
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const failure = error ?? projects.error?.message;
  return (
    <SettingsPage
      title={t("projects.title", "Projects")}
      icon={<CloudIcon name="folder" />}
      headerActions={
        team.role === "owner" && (
          <Button size="sm" variant="primary" disabled={busy || !team.features.relay} onClick={() => void create()}>
            <CloudIcon name="plus" />
            {t("teams.createProject", "Create project")}
          </Button>
        )
      }
    >
      {projects.data ? (
        <TeamProjectRows projects={projects.data} selected={project?.workbenchId} select={select} />
      ) : (
        !failure && <Text role="status">{t("projects.loading", "Loading projects…")}</Text>
      )}
      {project && (
        <Stack gap="sm">
          <Text textStyle="label/M/medium">{project.name ?? project.workbenchId}</Text>
          <TeamProjectSharing
            key={project.workbenchId}
            accountId={team.accountId}
            projectId={project.workbenchId}
            login={login}
            refresh={refresh}
          />
        </Stack>
      )}
      {failure && (
        <CloudError
          inline
          message={failure}
          onClose={error ? () => setError(undefined) : undefined}
          action={
            <Button size="sm" disabled={busy} onClick={() => (error ? void create() : projects.refresh())}>
              {t("actions.retry", "Retry")}
            </Button>
          }
        />
      )}
    </SettingsPage>
  );
};

export const TeamProjectRows = (props: {
  projects: TeamProjectAccess[];
  selected?: string;
  select: (projectId: string) => void;
}) => {
  const { projects, selected, select } = props;
  const { t } = useCloudContext();
  if (!projects.length)
    return <EmptyState title={t("projects.empty", "No projects")} icon={<CloudIcon name="folder" />} />;
  return (
    <Table.Root size="sm" variant="line">
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>{t("projects.project", "Project")}</Table.ColumnHeader>
          <Table.ColumnHeader>{t("members.title", "Members")}</Table.ColumnHeader>
          <Table.ColumnHeader>
            <Text srOnly>{t("sharing.title", "Project access")}</Text>
          </Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {projects.map((project) => {
          const name = project.name ?? project.workbenchId;
          return (
            <Table.Row key={project.workbenchId}>
              <Table.Cell>{name}</Table.Cell>
              <Table.Cell>{project.userIds.length}</Table.Cell>
              <Table.Cell textAlign="end">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("projects.accessNamed", "Project access for {{name}}", { name })}
                  aria-pressed={selected === project.workbenchId}
                  onClick={() => select(project.workbenchId)}
                >
                  {t("sharing.title", "Project access")}
                </Button>
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
};
