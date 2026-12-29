import { Button, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin } from "@pstdio/sdk/client";
import { ReadErrorRecovery } from "@pstdio/ui";
import { ChevronRight, MonitorSmartphone, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PaymentAlert } from "@/shared/cloud/payment-alert";
import type { SubscribeGoal } from "@/shared/cloud/subscribe-dialog";
import type { useBilling } from "@/shared/cloud/use-billing";
import { projectTeamAccountId } from "../data/project-copy-scope";
import { hasCloudAccess, isPlacePaused, isTeamPlace, ownedTeams, type ProjectPlace } from "../data/project-place";

const Offers = ({ onChoose }: { onChoose: (goal: SubscribeGoal) => void }) => {
  const { t } = useTranslation("projects");
  const offers = [
    {
      kind: "devices",
      label: t("plan.syncTitle", { defaultValue: "Sync on all your devices" }),
      icon: MonitorSmartphone,
    },
    { kind: "team", label: t("plan.shareTitle", { defaultValue: "Share with a team" }), icon: Users },
  ] as const;
  return (
    <Stack gap="0" mx="-2">
      {offers.map(({ kind, label, icon: Icon }) => (
        <Button key={kind} size="sm" variant="ghost" justifyContent="start" onClick={() => onChoose({ kind })}>
          <Icon size={14} aria-hidden />
          <Text as="span" flex="1" textAlign="start">
            {label}
          </Text>
          <ChevronRight size={14} aria-hidden />
        </Button>
      ))}
    </Stack>
  );
};

interface CloudAccessProps {
  login: DeviceLogin;
  account: AccountStatus;
  projectId: string;
  place: ProjectPlace;
  billing: ReturnType<typeof useBilling>;
  onSubscribe: (goal: SubscribeGoal) => void;
}

/** What this person can do to get Cloud for the project, or to keep it. Nothing while Cloud works and is paid. */
export const CloudAccess = ({ login, account, projectId, place, billing, onSubscribe }: CloudAccessProps) => {
  const { t } = useTranslation("projects");
  const plan = billing.data;
  const paused = isPlacePaused(account, projectId);
  const alert = (ended: boolean) =>
    plan && <PaymentAlert login={login} ended={ended} plan={plan} onSubscribe={() => onSubscribe({ kind: "plan" })} />;
  if (plan?.state === "late") return alert(false);
  // A subscription of this person covers only the teams they own. A copy also belongs to a team that they left.
  const teamId = projectTeamAccountId(account, projectId) ?? (isTeamPlace(place) ? place : undefined);
  const inOthersTeam = teamId && !ownedTeams(account).some((team) => team.accountId === teamId);
  if (inOthersTeam && place === "device" && account.cloudProjectsLoaded)
    return (
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("cloudPlace.othersTeam", {
          defaultValue: "Only the owner of this project's team can change where it syncs.",
        })}
      </Text>
    );
  if (inOthersTeam)
    return paused ? (
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("cloudPlace.teamPaused", {
          defaultValue: "Syncing is paused for this team. Its owner can turn it on again.",
        })}
      </Text>
    ) : null;
  // Someone who just paid gets Cloud with the next refresh.
  if (!account.cloudProjectsLoaded || plan?.state === "active") return null;
  if (!paused && hasCloudAccess(account)) return null;
  if (plan && (paused || plan.state === "ended")) return alert(true);
  if (plan) return <Offers onChoose={onSubscribe} />;
  if (plan === null)
    return (
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("cloudPlace.noAccess", { defaultValue: "Cloud access is not enabled for this account yet." })}
      </Text>
    );
  if (!billing.error) return null;
  return (
    <ReadErrorRecovery
      title={billing.error.message}
      retry={() => void billing.refetch()}
      retryLabel={t("opening.retry")}
    />
  );
};
