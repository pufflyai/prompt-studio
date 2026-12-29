import { Button, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, DeviceLogin } from "@pstdio/sdk/client";
import { ReadErrorRecovery } from "@pstdio/ui";
import { ChevronRight, MonitorSmartphone, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isPaused, PaymentAlert } from "@/shared/cloud/payment-alert";
import type { SubscribeGoal } from "@/shared/cloud/subscribe-dialog";
import type { useBilling } from "@/shared/cloud/use-billing";
import { hasCloudAccess, isTeamPlace, ownedTeams, type ProjectPlace } from "../data/project-place";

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
  place: ProjectPlace;
  billing: ReturnType<typeof useBilling>;
  onSubscribe: (goal: SubscribeGoal) => void;
}

/** What this person can do to get Cloud, or to keep it. Nothing while Cloud works and is paid. */
export const CloudAccess = ({ login, account, place, billing, onSubscribe }: CloudAccessProps) => {
  const { t } = useTranslation("projects");
  const plan = billing.data;
  if (plan && (plan.state === "late" || isPaused(account, plan)))
    return (
      <PaymentAlert login={login} account={account} plan={plan} onSubscribe={() => onSubscribe({ kind: "plan" })} />
    );
  if (!account.cloudProjectsLoaded || hasCloudAccess(account)) return null;
  const inOwnTeam = ownedTeams(account).some((team) => team.accountId === place);
  if (isTeamPlace(place) && !inOwnTeam)
    return (
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("cloudPlace.teamPaused", {
          defaultValue: "Syncing is paused for this team. Its owner can turn it on again.",
        })}
      </Text>
    );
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
