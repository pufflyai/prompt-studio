import { Text } from "@chakra-ui/react";
import type {
  CreatedTeamInviteCode,
  DeviceLogin,
  TeamAccount,
  TeamMember,
  TeamMembershipWrite,
} from "@pstdio/sdk/extensions";
import { DeleteConfirmationModal } from "@pstdio/ui";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError, cloudErrorMessage } from "./cloud-error";
import { InviteMember } from "./invite-member";
import { TeamActions } from "./team-actions";
import { TeamDialog } from "./team-dialog";
import { TeamOwnership } from "./team-ownership";
import { useTeamQuery } from "./team-query";

interface TeamAdministrationValue {
  team: TeamAccount;
  login: DeviceLogin;
  members?: TeamMember[];
  busy: boolean;
  failure?: string;
  retry: () => void;
  invite: () => void;
  manage: () => void;
  leave: () => void;
  remove: (member: TeamMember) => void;
  transfer: (member: TeamMember) => void;
}
const TeamAdministrationContext = createContext<TeamAdministrationValue | null>(null);
export const useTeamAdministration = () => useContext(TeamAdministrationContext);

interface TeamMembersProps {
  team: TeamAccount;
  login: DeviceLogin;
  refresh: () => void;
  children: ReactNode;
}

export const TeamAdministration = (props: TeamMembersProps) => {
  const { team, login, refresh, children } = props;
  const { client, t } = useCloudContext();
  const expected = { accountId: login.accountId, managerOrigin: login.managerOrigin };
  const [advanced, setAdvanced] = useState(false);
  const roster = useTeamQuery({ op: "members", accountId: team.accountId }, login);
  const codes = useTeamQuery(
    { op: "inviteCodes", accountId: team.accountId },
    login,
    advanced && team.role === "owner",
  );
  const ownership = useTeamQuery({ op: "ownershipOffer", accountId: team.accountId }, login, advanced);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  // Each opened invite dialog is a session; a code returned after its dialog closed is never shown.
  const inviteSession = useRef(0);
  const lifetime = useRef({ open: true });
  const [error, setError] = useState<string>();
  const [inviting, setInviting] = useState(false);
  const [invitation, setInvitation] = useState<CreatedTeamInviteCode>();
  const [confirm, setConfirm] = useState<{ member?: TeamMember; transfer?: boolean }>();
  useEffect(() => {
    const owner = { open: true };
    lifetime.current = owner;
    return () => {
      owner.open = false;
    };
  }, []);
  const changed = () => {
    roster.refresh();
    if (team.role === "owner") codes.refresh();
    ownership.refresh();
    refresh();
  };
  const mutate = async (request: TeamMembershipWrite) => {
    if (working.current) return;
    working.current = true;
    const owner = lifetime.current;
    const session = inviteSession.current;
    setBusy(true);
    setError(undefined);
    try {
      const result = await client.account.writeTeamMembership(request, expected);
      changed();
      if (!owner.open) return;
      if ("code" in result && session === inviteSession.current) setInvitation(result);
      if (request.op === "cancelInvitation" && request.invitationId === invitation?.id) setInvitation(undefined);
      setConfirm(undefined);
    } catch (cause) {
      if (owner.open) setError(cloudErrorMessage(cause));
      throw cause;
    } finally {
      working.current = false;
      if (owner.open) setBusy(false);
    }
  };
  const invite = () => {
    setInviting(true);
    void mutate({ op: "inviteCode", accountId: team.accountId }).catch(() => {});
  };
  const closeInvite = () => {
    inviteSession.current += 1;
    setInviting(false);
    setInvitation(undefined);
    setError(undefined);
  };
  const failure = error ?? roster.error?.message ?? ownership.error?.message;
  return (
    <TeamAdministrationContext
      value={{
        team,
        login,
        members: roster.data,
        busy,
        failure,
        retry: changed,
        invite,
        manage: () => setAdvanced(true),
        leave: () => setConfirm({}),
        remove: (member) => setConfirm({ member }),
        transfer: (member) => {
          setAdvanced(true);
          setConfirm({ member, transfer: true });
        },
      }}
    >
      {children}
      {advanced && !confirm && (
        <TeamDialog title={t("teams.actions", "Team actions")} close={() => setAdvanced(false)}>
          <TeamActions
            team={team}
            userId={login.accountId}
            members={roster.data}
            codes={codes.data}
            offer={ownership.data}
            error={failure ?? codes.error?.message}
            busy={busy}
            mutate={mutate}
            leave={() => setConfirm({})}
            retry={changed}
          />
        </TeamDialog>
      )}
      {confirm?.transfer && confirm.member && (
        <TeamDialog
          title={t("ownership.transferNamed", "Transfer ownership to {{name}}?", { name: confirm.member.name })}
          close={() => {
            setConfirm(undefined);
            setAdvanced(false);
          }}
          action={t("ownership.offer", "Offer ownership")}
          disabled={busy || ownership.data !== null}
          submit={
            ownership.data
              ? undefined
              : () => {
                  if (confirm.member && ownership.data === null)
                    void mutate({
                      op: "offerOwnership",
                      accountId: team.accountId,
                      recipientUserId: confirm.member.userId,
                    }).catch(() => {});
                }
          }
        >
          {ownership.data && roster.data ? (
            <TeamOwnership
              team={team}
              userId={login.accountId}
              roster={roster.data}
              offer={ownership.data}
              busy={busy}
              mutate={mutate}
            />
          ) : (
            <Text>
              {ownership.loading
                ? t("teams.loading", "Loading teams…")
                : t("ownership.confirm", "They must accept before ownership changes. You remain the owner until then.")}
            </Text>
          )}
          {failure && (
            <CloudError
              inline
              message={failure}
              action={
                <Button size="sm" disabled={busy} onClick={changed}>
                  {t("actions.retry", "Retry")}
                </Button>
              }
            />
          )}
        </TeamDialog>
      )}
      {inviting && (
        <InviteMember
          invitation={invitation}
          busy={busy}
          error={error}
          clearError={() => setError(undefined)}
          retry={invite}
          close={closeInvite}
          revoke={() => {
            if (invitation)
              void mutate({ op: "cancelInvitation", accountId: team.accountId, invitationId: invitation.id })
                .then(closeInvite)
                .catch(() => {});
          }}
        />
      )}
      {confirm && !confirm.transfer && (
        <DeleteConfirmationModal
          open
          onClose={() => setConfirm(undefined)}
          confirmDisabled={busy}
          headline={
            confirm.member
              ? t("members.removeNamed", "Remove {{name}}", { name: confirm.member.name })
              : t("members.leave", "Leave team")
          }
          notificationText={t(
            "members.removeEffect",
            "Access to the team and its projects will be removed. Downloaded copies remain.",
          )}
          buttonText={confirm.member ? t("members.remove", "Remove member") : t("members.leave", "Leave team")}
          onDelete={() =>
            mutate(
              confirm.member
                ? { op: "removeMember", accountId: team.accountId, userId: confirm.member.userId }
                : { op: "leave", accountId: team.accountId },
            )
          }
        >
          {error && <CloudError inline message={error} onClose={() => setError(undefined)} />}
        </DeleteConfirmationModal>
      )}
    </TeamAdministrationContext>
  );
};
