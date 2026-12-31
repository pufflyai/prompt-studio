import { Avatar, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin } from "@pstdio/sdk/client";
import { accountEvents } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, SearchableMenu, Tooltip } from "@pstdio/ui";
import { ChevronDown, Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery, getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { SubscribeDialog, type SubscribeGoal } from "@/shared/cloud/subscribe-dialog";
import { useBilling } from "@/shared/cloud/use-billing";
import {
  canChangePlace,
  isPlacePaused,
  isTeamPlace,
  ownedTeams,
  type ProjectPlace,
  projectPlace,
  useChangePlace,
  useProjectPlace,
} from "../data/project-place";
import { CloudAccess } from "./cloud-access";
import { InviteDialog } from "./invite-dialog";
import { LeavePlace } from "./leave-place";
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
            <Avatar.Root size="2xs" role="img" aria-label={person.name}>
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
  /** Choosing the current place then keeps the project there. */
  moving: boolean;
  onChoose: (place: ProjectPlace) => void;
  onNewTeam: () => void;
}

const PlaceMenu = ({ account, place, canSubscribe, disabled, moving, onChoose, onNewTeam }: PlaceMenuProps) => {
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
    onSelect: () => (moving || id !== place) && onChoose(id),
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
  const { account, place, pending, movingTo, error, dismissError } = useProjectPlace(projectId);
  const change = useChangePlace();
  const placeName = usePlaceName(account);
  const [leaving, setLeaving] = useState<{ from: ProjectPlace; to: ProjectPlace; invite?: boolean }>();
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [inviting, setInviting] = useState<string>();
  const [subscribing, setSubscribing] = useState<{ goal: SubscribeGoal; confirmed?: ProjectPlace }>();
  const billing = useBilling(login);
  if (!account) return null;
  const Icon = placeIcon(place);
  const shared = isTeamPlace(place);
  const owned = ownedTeams(account);
  const plan = billing.data;
  const canSubscribe = plan?.state === "none" || plan?.state === "ended";
  // Another device can have shared the project since the last render, for example during a payment.
  const placeNow = () => projectPlace(getDashboardAccountStatusQuery().getSnapshot().data, projectId);
  /** `confirmed` is the place that the person already agreed to leave. */
  const subscribeFor = (goal: SubscribeGoal, confirmed?: ProjectPlace) => setSubscribing({ goal, confirmed });
  const move = (to: ProjectPlace, onSuccess?: () => void) => change.mutate({ projectId, to }, { onSuccess });
  const moveAndInvite = (teamId: string) => move(teamId, () => setInviting(teamId));
  const shareWith = (to: string) => {
    const from = placeNow();
    if (isTeamPlace(from)) setLeaving({ from, to, invite: true });
    else moveAndInvite(to);
  };
  const moveTo = (to: ProjectPlace) => {
    const withoutCloud = owned.some((team) => team.accountId === to && !team.features.relay);
    return withoutCloud ? subscribeFor({ kind: "team", teamId: to }, placeNow()) : move(to);
  };
  // Everybody else stops getting changes, so this asks first.
  const choose = (to: ProjectPlace) => {
    const from = placeNow();
    if (to !== from && (isTeamPlace(from) || to === "device")) setLeaving({ from, to });
    else moveTo(to);
  };
  const canInvite = owned.some((team) => team.accountId === place) && !isPlacePaused(account, projectId);
  const invitedTeam = owned.find((team) => team.accountId === inviting);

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
          disabled={pending}
          moving={Boolean(movingTo)}
          onChoose={choose}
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
      <CloudAccess
        login={login}
        account={account}
        projectId={projectId}
        place={place}
        billing={billing}
        onSubscribe={subscribeFor}
      />
      {movingTo && (
        <Text role="status" textStyle="paragraph/S/regular" color="fg.muted">
          {t("cloudPlace.moving", { defaultValue: "Moving to {{place}}", place: placeName(movingTo) })}
        </Text>
      )}
      {error && <AlertMessage compact status="error" title={error.message} onClose={dismissError} />}
      {shared && (
        <TeamPeople
          key={place}
          teamId={place}
          login={login}
          onInvite={canInvite ? () => setInviting(place) : undefined}
        />
      )}
      {invitedTeam && (
        <InviteDialog
          login={login}
          team={{ id: invitedTeam.accountId, name: invitedTeam.name }}
          projectId={projectId}
          moving={account.teamProjects?.[projectId] !== invitedTeam.accountId}
          onClose={() => setInviting(undefined)}
        />
      )}
      {leaving?.from === place && (
        <LeavePlace
          projectName={projectName}
          from={place}
          to={leaving.to}
          placeName={placeName}
          onConfirm={() => (leaving.invite ? moveAndInvite(leaving.to) : moveTo(leaving.to))}
          onClose={() => setLeaving(undefined)}
        />
      )}
      {creatingTeam && (
        <NewTeamDialog
          login={login}
          onClose={() => setCreatingTeam(false)}
          onCreated={shareWith}
          onNeedsPayment={canSubscribe ? (teamId) => subscribeFor({ kind: "team", teamId }) : undefined}
        />
      )}
      {subscribing && (
        <SubscribeDialog
          login={login}
          goal={subscribing.goal}
          onClose={() => setSubscribing(undefined)}
          onSubscribed={(done) => {
            if (done.kind === "devices") return choose("you");
            if (done.kind !== "team" || !done.teamId) return;
            if (subscribing.confirmed === placeNow()) moveAndInvite(done.teamId);
            else shareWith(done.teamId);
          }}
        />
      )}
    </Stack>
  );
};
