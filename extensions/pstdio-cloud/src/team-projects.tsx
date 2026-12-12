import { Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin, TeamAccount, TeamProjectAccess } from "@pstdio/sdk/extensions";
import { EmptyState } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon } from "./cloud-label";
import { TeamProjectSharing } from "./team-project-sharing";
import { useTeamQuery } from "./team-query";
import { TeamTable } from "./team-table";

export const TeamProjects = ({
  team,
  login,
  refresh,
}: {
  team: TeamAccount;
  login: DeviceLogin;
  refresh: () => void;
}) => {
  const { t } = useCloudContext();
  const projects = useTeamQuery({ op: "projectAccess", accountId: team.accountId }, login);
  const [selected, select] = useState<string>();
  const project = projects.data?.find(({ workbenchId }) => workbenchId === selected);
  return (
    <Stack h="full" minH="0" gap="0">
      {projects.error && (
        <CloudError
          inline
          message={projects.error.message}
          action={
            <Button size="sm" onClick={projects.refresh}>
              {t("actions.retry", "Retry")}
            </Button>
          }
        />
      )}
      {projects.data ? (
        <TeamProjectRows projects={projects.data} select={select} />
      ) : (
        !projects.error && <Text role="status">{t("projects.loading", "Loading projects…")}</Text>
      )}
      {selected && (
        <TeamProjectSharing
          key={selected}
          accountId={team.accountId}
          projectId={selected}
          name={project?.name ?? selected}
          login={login}
          refresh={refresh}
          close={() => select(undefined)}
        />
      )}
    </Stack>
  );
};
export const TeamProjectRows = ({
  projects,
  select,
}: {
  projects: TeamProjectAccess[];
  select: (projectId: string) => void;
  selected?: string;
}) => {
  const { t } = useCloudContext();
  return (
    <TeamTable
      id="projects"
      hiddenColumns={["id"]}
      getRowId={(row) => String(row.id)}
      data={projects.map((project) => {
        const name = project.name ?? project.workbenchId;
        return {
          id: project.workbenchId,
          [t("projects.project", "Project")]: name,
          [t("members.title", "Members")]: {
            display: (
              <Button
                size="2xs"
                variant="ghost"
                aria-label={t("projects.manageMembersNamed", "Manage members for {{name}}", { name })}
                onClick={() => select(project.workbenchId)}
              >
                <CloudIcon name="users" />
                {t("projects.manageMembers", "Manage members")}
              </Button>
            ),
            sortValue: name,
          },
        };
      })}
      contentPlaceholder={
        projects.length ? undefined : (
          <EmptyState title={t("projects.empty", "No projects")} icon={<CloudIcon name="folder" />} />
        )
      }
    />
  );
};
