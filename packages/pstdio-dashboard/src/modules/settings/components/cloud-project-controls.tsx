import { Button, HStack, Stack } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import { AlertMessage, DeleteConfirmationModal, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { getCollection } from "@/lib/sync/collections";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";

const useCloudProjectName = (projectId: string) => {
  useCollectionSelection({ tables: ["projects"] });
  const row = getCollection("projects").get(projectId);
  return row && !row.deleted_at && typeof row.name === "string" ? row.name : undefined;
};

export const CloudProjectControls = ({ account, projectId }: { account: AccountStatus; projectId: string }) => {
  const { t } = useTranslation("settings");
  const name = useCloudProjectName(projectId);
  const [confirm, setConfirm] = useState(false);
  const actions = getApiClient().account;
  const teamId = account.teamProjectOwners?.[projectId] ?? account.teamProjects?.[projectId];
  const team = account.teamAccounts?.find(({ accountId }) => accountId === teamId);
  const syncing = account.cloudProjects.includes(projectId) || Boolean(account.teamProjects?.[projectId]);
  const hasTeamAccess = account.teamProjects?.[projectId] === teamId;
  const canManageTeam = team?.features.relay && (team.role === "owner" || (syncing && hasTeamAccess));
  const canManage = Boolean(account.cloudProjectsLoaded && (teamId ? canManageTeam : account.features?.relay));
  let syncDescription = t("cloud.projectSyncOff", { defaultValue: "Cloud sync is off" });
  if (syncing) {
    syncDescription = team
      ? t("cloud.sharedWithTeam", { defaultValue: "Shared with {{team}}", team: team.name })
      : t("cloud.syncsAcrossDevices", { defaultValue: "Syncs across your devices" });
  }
  const membership = useMutation({
    mutationFn: (local: boolean) => (local ? actions.stopProjectSync(projectId) : actions.syncProject(projectId)),
  });

  if (!name || (!canManage && !syncing)) return null;
  return (
    <>
      <SimpleCard>
        <SimpleCardBody>
          <Stack gap="sm">
            <HStack justify="space-between" flexWrap="wrap">
              <ParamEditor
                params={[
                  {
                    id: "project",
                    type: "property",
                    name: t("cloud.currentProject", { defaultValue: "Current project" }),
                    value: name,
                  },
                  {
                    id: "sync",
                    type: "property",
                    name: t("cloud.projectSync", { defaultValue: "Sync" }),
                    value: syncDescription,
                  },
                ]}
              />
              {canManage && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={membership.isPending}
                  onClick={() => (syncing ? setConfirm(true) : membership.mutate(false))}
                >
                  {syncing
                    ? t("cloud.makeLocal", { defaultValue: "Make local" })
                    : t("cloud.syncProject", { defaultValue: "Sync with Cloud" })}
                </Button>
              )}
            </HStack>
            {membership.error && !confirm && <AlertMessage compact status="error" title={membership.error.message} />}
          </Stack>
        </SimpleCardBody>
      </SimpleCard>
      {confirm && (
        <DeleteConfirmationModal
          open
          confirmDisabled={membership.isPending || !canManage || !syncing}
          onClose={() => setConfirm(false)}
          onDelete={async () => {
            await membership.mutateAsync(true);
          }}
          headline={t("cloud.confirmMakeLocal", { defaultValue: "Make {{name}} local?", name })}
          notificationText={t("cloud.makeLocalEffect", {
            defaultValue: "Sync stops on all devices. Each device keeps its copy.",
          })}
          buttonText={t("cloud.makeLocal", { defaultValue: "Make local" })}
        >
          {membership.error && <AlertMessage compact status="error" title={membership.error.message} />}
        </DeleteConfirmationModal>
      )}
    </>
  );
};
