import { Avatar, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin } from "@pstdio/sdk/client";
import { accountEvents } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, DeleteConfirmationModal, SearchableMenu, Tooltip } from "@pstdio/ui";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import {
  canChangePlace,
  hasCloudAccess,
  isTeamPlace,
  ownedTeams,
  type ProjectPlace,
  useChangePlace,
  useProjectPlace,
} from "../data/project-place";
import { NewTeamDialog } from "./new-team-dialog";
import { placeIcon, usePlaceName } from "./place-names";

const TeamPeople = ({ teamId, login }: { teamId: string; login: DeviceLogin }) => {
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
  if (!people?.length) return null;
  return (
    <HStack gap="2xs" flexWrap="wrap">
      {people.map((person) => (
        <Tooltip key={person.userId} content={person.name}>
          <Avatar.Root size="2xs">
            <Avatar.Fallback name={person.name} />
          </Avatar.Root>
        </Tooltip>
      ))}
    </HStack>
  );
};

interface PlaceMenuProps {
  account: AccountStatus;
  place: ProjectPlace;
  disabled: boolean;
  onChoose: (place: ProjectPlace) => void;
  onNewTeam: () => void;
}

const PlaceMenu = ({ account, place, disabled, onChoose, onNewTeam }: PlaceMenuProps) => {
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
  const { account, place, pending, movingTo, error } = useProjectPlace(projectId);
  const change = useChangePlace();
  const placeName = usePlaceName(account);
  const [leaving, setLeaving] = useState<ProjectPlace>();
  const [creatingTeam, setCreatingTeam] = useState(false);
  if (!account) return null;
  const Icon = placeIcon(place);
  const shared = isTeamPlace(place);
  const moveTo = (to: ProjectPlace) => change.mutate({ projectId, to });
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
      {error && <AlertMessage compact status="error" title={error.message} />}
      {shared && <TeamPeople key={place} teamId={place} login={login} />}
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
          // A project that already belongs to a team stays there.
          onCreated={(teamId) => !shared && moveTo(teamId)}
        />
      )}
    </Stack>
  );
};
