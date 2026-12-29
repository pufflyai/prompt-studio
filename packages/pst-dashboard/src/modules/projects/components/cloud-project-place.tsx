import { Avatar, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin } from "@pstdio/sdk/client";
import { accountEvents } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, DeleteConfirmationModal, SearchableMenu, Tooltip } from "@pstdio/ui";
import { ChevronDown, Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { SubscribeDialog, type SubscribeGoal } from "@/shared/cloud/subscribe-dialog";
import { useBilling } from "@/shared/cloud/use-billing";
import {
  canChangePlace,
  isTeamPlace,
  ownedTeams,
  type ProjectPlace,
  useChangePlace,
  useProjectPlace,
} from "../data/project-place";
import { CloudAccess } from "./cloud-access";
import { InviteDialog } from "./invite-dialog";
import { NewTeamDialog } from "./new-team-dialog";
import { placeIcon, usePlaceName } from "./place-names";

const TeamPeople = ({ teamId, login, onInvite }: { teamId: string; login: DeviceLogin; onInvite?: () => void }) => {
  const { t } = useTranslation("projects");
  const runtime = getRuntimeCollections();
  const { accountId, managerOrigin } = login;
  const { data: people } = useScopedQuery(
    getDashboardScopedQueries(runtime).query({
      id: "account.team-people",
      params: { teamId },
      dependsOn: [accountEvents.changed.id],
      read: () =>
        getRuntimeApiClient(runtime).account.readTeamMembership(
          { op: "members", accountId: teamId },
          { accountId, managerOrigin },
        ),
    }),
  );
  return (
    <HStack gap="sm" justify="space-between">
      <HStack gap="2xs" flexWrap="wrap">
        {people?.map((person) => (
          <Tooltip key={person.userId} content={person.name}>
            <Avatar.Root size="2xs">
              <Avatar.Fallback name={person.name} />
            </Avatar.Root>
          </Tooltip>
        ))}
      </HStack>
      {onInvite && (
        <Button size="xs" variant="ghost" flexShrink="0" onClick={onInvite}>
          <UserPlus size={14} aria-hidden />
          {t("invite.open", { defaultValue: "Invite" })}
        </Button>
      )}
    </HStack>
  );
};

interface PlaceMenuProps {
  account: AccountStatus;
  place: ProjectPlace;
  /** The person can subscribe, so a team without Cloud can be chosen too. */
  canSubscribe: boolean;
  disabled: boolean;
  onChoose: (place: ProjectPlace) => void;
  onNewTeam: () => void;
}

const PlaceMenu = ({ account, place, canSubscribe, disabled, onChoose, onNewTeam }: PlaceMenuProps) => {
  const { t } = useTranslation("projects");
  const placeName = usePlaceName(account);
  const Icon = placeIcon(place);
  const personal = Boolean(account.features?.relay);
  const choice = (id: ProjectPlace, enabled = true) => ({
    id,
    label: placeName(id),
    icon: placeIcon(id),
    isSelected: id === place,
    isDisabled: !enabled,
    secondaryLabel: enabled ? undefined : t("cloudPlace.notEnabled", { defaultValue: "Not enabled yet" }),
    onSelect: () => id !== place && onChoose(id),
  });
  return (
    <SearchableMenu
      showSearch={false}
      searchPlaceholder=""
      emptyState=""
      trigger={
        <Button
          size="sm"
          variant="outline"
          w="full"
          minW="0"
          justifyContent="start"
          disabled={disabled}
          aria-label={t("cloudPlace.choose", { defaultValue: "Where this project syncs" })}
        >
          <Icon size={14} aria-hidden />
          <Text as="span" flex="1" textAlign="start" truncate>
            {placeName(place)}
          </Text>
          <ChevronDown size={14} aria-hidden />
        </Button>
      }
      items={[
        choice("device"),
        choice("you", personal),
        ...ownedTeams(account).map((team) => choice(team.accountId, team.features.relay || canSubscribe)),
        ...(personal
          ? [
              {
                id: "new-team",
                label: t("cloudPlace.newTeam", { defaultValue: "New team…" }),
                icon: Plus,
                onSelect: onNewTeam,
              },
            ]
          : []),
      ]}
    />
  );
};

interface CloudProjectPlaceProps {
  login: DeviceLogin;
  projectId: string;
  projectName: string;
}

/** Shows who can open the project and lets its owner change that. */
export const CloudProjectPlace = ({ login, projectId, projectName }: CloudProjectPlaceProps) => {
  const { t } = useTranslation("projects");
  const { account, place, pending, movingTo, error } = useProjectPlace(projectId);
  const change = useChangePlace();
  const placeName = usePlaceName(account);
  const [leaving, setLeaving] = useState<ProjectPlace>();
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [inviting, setInviting] = useState<string>();
  const [subscribing, setSubscribing] = useState<{ goal: SubscribeGoal; moves: boolean }>();
  const billing = useBilling(login);
  if (!account) return null;
  const Icon = placeIcon(place);
  const shared = isTeamPlace(place);
  const owned = ownedTeams(account);
  const plan = billing.data;
  const canSubscribe = plan?.state === "none" || plan?.state === "ended";
  const subscribeFor = (goal: SubscribeGoal, moves = !shared) => setSubscribing({ goal, moves });
  const moveTo = (to: ProjectPlace) => {
    const team = owned.find(({ accountId }) => accountId === to);
    if (team && !team.features.relay) return subscribeFor({ kind: "team", teamId: to }, true);
    change.mutate({ projectId, to });
  };
  // A project that already belongs to a team stays there, unless the person chose to move it.
  const continueWithTeam = (teamId: string, moves = !shared) => {
    if (!moves) return setInviting(teamId);
    change.mutate({ projectId, to: teamId }, { onSuccess: () => setInviting(teamId) });
  };
  const invitedTeam = owned.find((team) => team.accountId === inviting);
  const staysShared = leaving && isTeamPlace(leaving);

  return (
    <Stack gap="xs" w="full">
      <Text textStyle="label/S/medium" color="fg.muted" truncate>
        {projectName}
      </Text>
      {canChangePlace(account, projectId) ? (
        <PlaceMenu
          account={account}
          place={place}
          canSubscribe={canSubscribe}
          disabled={pending || Boolean(movingTo)}
          // Teammates stop getting changes, so leaving a team asks first.
          onChoose={shared ? setLeaving : moveTo}
          onNewTeam={() => setCreatingTeam(true)}
        />
      ) : (
        <HStack gap="xs" minW="0" minH="8">
          <Icon size={14} aria-hidden />
          <Text textStyle="label/S/regular" truncate>
            {placeName(place)}
          </Text>
        </HStack>
      )}
      <CloudAccess login={login} account={account} place={place} billing={billing} onSubscribe={subscribeFor} />
      {movingTo && (
        <Text role="status" textStyle="paragraph/S/regular" color="fg.muted">
          {t("cloudPlace.moving", { defaultValue: "Moving to {{place}}", place: placeName(movingTo) })}
        </Text>
      )}
      {error && <AlertMessage compact status="error" title={error.message} />}
      {shared && (
        <TeamPeople
          key={place}
          teamId={place}
          login={login}
          onInvite={owned.some((team) => team.accountId === place) ? () => setInviting(place) : undefined}
        />
      )}
      {invitedTeam && (
        <InviteDialog
          key={invitedTeam.accountId}
          login={login}
          team={{ id: invitedTeam.accountId, name: invitedTeam.name }}
          // While the project still moves to the team, a link cannot name it yet.
          projectId={account.teamProjects?.[projectId] === invitedTeam.accountId ? projectId : undefined}
          onClose={() => setInviting(undefined)}
        />
      )}
      {leaving && (
        <DeleteConfirmationModal
          open
          onClose={() => setLeaving(undefined)}
          onDelete={() => moveTo(leaving)}
          headline={
            staysShared
              ? t("cloudPlace.confirmMove", {
                  defaultValue: "Move {{name}} to {{place}}?",
                  name: projectName,
                  place: placeName(leaving),
                })
              : t("cloudPlace.confirmStop", { defaultValue: "Stop sharing {{name}}?", name: projectName })
          }
          notificationText={t("cloudPlace.leaveEffect", {
            defaultValue: "{{team}} stops getting changes. Everyone keeps the copy they have.",
            team: placeName(place),
          })}
          buttonText={
            staysShared
              ? t("cloudPlace.move", { defaultValue: "Move" })
              : t("cloudPlace.stop", { defaultValue: "Stop sharing" })
          }
        />
      )}
      {creatingTeam && (
        <NewTeamDialog
          login={login}
          onClose={() => setCreatingTeam(false)}
          onCreated={(teamId) => continueWithTeam(teamId)}
          onNeedsPayment={canSubscribe ? (teamId) => subscribeFor({ kind: "team", teamId }) : undefined}
        />
      )}
      {subscribing && (
        <SubscribeDialog
          login={login}
          goal={subscribing.goal}
          onClose={() => setSubscribing(undefined)}
          onSubscribed={(done) => {
            if (done.kind === "devices") moveTo("you");
            if (done.kind === "team" && done.teamId) continueWithTeam(done.teamId, subscribing.moves);
          }}
        />
      )}
    </Stack>
  );
};
