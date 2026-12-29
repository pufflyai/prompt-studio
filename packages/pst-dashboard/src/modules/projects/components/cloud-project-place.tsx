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
import {
  canChangePlace,
  hasCloudAccess,
  isTeamPlace,
  ownedTeams,
  type ProjectPlace,
  projectPlace,
  useChangePlace,
  useProjectPlace,
} from "../data/project-place";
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
  disabled: boolean;
  /** Choosing the current place then keeps the project there. */
  moving: boolean;
  onChoose: (place: ProjectPlace) => void;
  onNewTeam: () => void;
}

const PlaceMenu = ({ account, place, disabled, moving, onChoose, onNewTeam }: PlaceMenuProps) => {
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
        ...ownedTeams(account).map((team) => choice(team.accountId, team.features.relay)),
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
  if (!account) return null;
  const Icon = placeIcon(place);
  const shared = isTeamPlace(place);
  const moveTo = (to: ProjectPlace, onSuccess?: () => void) => change.mutate({ projectId, to }, { onSuccess });
  const owned = ownedTeams(account);
  const invitedTeam = owned.find((team) => team.accountId === inviting);
  // Everybody else stops getting changes, so this asks first. Another device can have shared the project since the
  // last render, for example while a new team was created.
  const placeNow = () => projectPlace(getDashboardAccountStatusQuery().getSnapshot().data, projectId);
  const choose = (to: ProjectPlace) => {
    const from = placeNow();
    if (to !== from && (isTeamPlace(from) || to === "device")) setLeaving({ from, to });
    else moveTo(to);
  };
  const moveAndInvite = (to: ProjectPlace) => moveTo(to, () => setInviting(to));
  const shareWith = (to: string) => {
    const from = placeNow();
    if (isTeamPlace(from)) setLeaving({ from, to, invite: true });
    else moveAndInvite(to);
  };

  return (
    <Stack gap="xs" w="full">
      <Text textStyle="label/S/medium" color="fg.muted" truncate>
        {projectName}
      </Text>
      {canChangePlace(account, projectId) ? (
        <PlaceMenu
          account={account}
          place={place}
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
      {account.cloudProjectsLoaded && !hasCloudAccess(account) && (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("cloudPlace.noAccess", { defaultValue: "Cloud access is not enabled for this account yet." })}
        </Text>
      )}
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
          onInvite={owned.some((team) => team.accountId === place) ? () => setInviting(place) : undefined}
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
      {creatingTeam && <NewTeamDialog login={login} onClose={() => setCreatingTeam(false)} onCreated={shareWith} />}
    </Stack>
  );
};
