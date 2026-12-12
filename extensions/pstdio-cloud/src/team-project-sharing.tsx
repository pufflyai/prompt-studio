import { Avatar, HStack, Stack, Text, VisuallyHidden } from "@chakra-ui/react";
import type { DeviceLogin, TeamMember } from "@pstdio/sdk/extensions";
import { DeleteConfirmationModal, Palette } from "@pstdio/ui";
import { useRef, useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon } from "./cloud-label";
import { useTeamQuery } from "./team-query";

interface TeamProjectSharingProps {
  accountId: string;
  projectId: string;
  login: DeviceLogin;
  refresh: () => void;
  name: string;
  close: () => void;
}

export const TeamProjectSharing = (props: TeamProjectSharingProps) => {
  const { accountId, projectId, refresh, login, name, close } = props;
  const { client, t } = useCloudContext();
  const expected = { accountId: login.accountId, managerOrigin: login.managerOrigin };
  const projects = useTeamQuery({ op: "projectAccess", accountId }, login);
  const members = useTeamQuery({ op: "members", accountId }, login);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [confirmation, setConfirmation] = useState<TeamMember>();
  const project = projects.data?.find(({ workbenchId }) => workbenchId === projectId);
  if (confirmation && projects.data && !project?.userIds.includes(confirmation.userId)) setConfirmation(undefined);
  const reload = () => {
    projects.refresh();
    members.refresh();
    refresh();
  };
  const change = async (member: TeamMember, granted: boolean) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await client.account.writeTeamMembership(
        { op: "setProjectAccess", accountId, workbenchId: projectId, userId: member.userId, granted },
        expected,
      );
      setConfirmation(undefined);
      reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const failure = error ?? projects.error?.message ?? members.error?.message;
  return (
    <>
      <Palette
        open
        label={t("sharing.titleNamed", "Project access: {{name}}", { name })}
        placeholder={t("sharing.search", "Search members…")}
        inputIcon={<CloudIcon name="search" />}
        emptyLabel={
          (!projects.data || !members.data) && !failure
            ? t("sharing.loading", "Loading project access…")
            : t("sharing.noMembers", "No members found.")
        }
        onClose={close}
        footerStart={
          <Stack gap="xs" minW="0">
            <Text textStyle="label/S/regular" color="fg.muted" truncate>
              {name}
            </Text>
            {projects.data && members.data && !project && (
              <Text color="fg.muted">
                {t("sharing.unavailable", "This project is no longer available to your account.")}
              </Text>
            )}
            {!confirmation && failure && (
              <CloudError
                inline
                message={failure}
                onClose={error ? () => setError(undefined) : undefined}
                action={
                  <Button size="sm" disabled={busy} onClick={reload}>
                    {t("actions.retry", "Retry")}
                  </Button>
                }
              />
            )}
          </Stack>
        }
        footerEnd={
          <Button size="xs" variant="ghost" onClick={close}>
            {t("members.done", "Done")}
          </Button>
        }
        entries={(project && members.data ? members.data : []).map((member) => ({
          id: member.userId,
          searchText: member.name,
          icon: (
            <Avatar.Root size="2xs">
              <Avatar.Fallback name={member.name} />
            </Avatar.Root>
          ),
          label: (
            <HStack gap="sm" minW="0">
              <Text truncate>{member.name}</Text>
              <VisuallyHidden>
                {project!.userIds.includes(member.userId)
                  ? t("sharing.hasAccess", "Has access")
                  : t("sharing.noAccess", "No access")}
              </VisuallyHidden>
            </HStack>
          ),
          isSelected: project!.userIds.includes(member.userId),
          endContent:
            member.role === "owner" ? (
              <HStack gap="xs">
                <Text textStyle="label/XS" color="fg.muted">
                  {t("teams.owner", "Owner")}
                </Text>
                {project!.userIds.includes(member.userId) && <CloudIcon name="check" compact />}
              </HStack>
            ) : undefined,
          onActivate: () => {
            if (working.current || projects.error || members.error) return;
            if (project!.userIds.includes(member.userId)) setConfirmation(member);
            else void change(member, true).catch(() => {});
          },
        }))}
      />
      {confirmation && (
        <DeleteConfirmationModal
          open
          onClose={() => setConfirmation(undefined)}
          confirmDisabled={busy}
          onDelete={() => change(confirmation, false)}
          headline={t("sharing.revokeNamed", "Revoke access for {{name}}", { name: confirmation.name })}
          buttonText={t("sharing.revoke", "Revoke access")}
          notificationText={t(
            "sharing.revokeEffect",
            "New activity will stop syncing to this person after their current access expires. They keep downloaded copies.",
          )}
        >
          {error && <CloudError inline message={error} onClose={() => setError(undefined)} />}
        </DeleteConfirmationModal>
      )}
    </>
  );
};

export const TeamProjectAccessAction = (props: Omit<TeamProjectSharingProps, "name" | "close">) => {
  const [open, setOpen] = useState(false);
  const { t } = useCloudContext();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t("sharing.title", "Project access")}
      </Button>
      {open && <TeamProjectSharing {...props} name={t("project.title", "This project")} close={() => setOpen(false)} />}
    </>
  );
};
