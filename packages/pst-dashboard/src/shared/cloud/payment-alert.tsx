import { Button } from "@chakra-ui/react";
import type { AccountStatus, BillingStatus, DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { useBillingFormat, usePaymentPages } from "./use-billing";

/** An ended subscription changes nothing for someone who still has Cloud another way. */
export const hasEnded = (account: AccountStatus, plan?: BillingStatus | null) =>
  plan?.state === "ended" &&
  (!account.features?.relay ||
    Boolean(account.teamAccounts?.some((team) => team.role === "owner" && !team.features.relay)));

const isPast = (date: string) => Date.parse(date) <= Date.now();

interface PaymentAlertProps {
  login: DeviceLogin;
  /** Nothing pays for Cloud now, so the person has to subscribe again. */
  ended: boolean;
  plan: BillingStatus;
  onSubscribe: () => void;
}

export const PaymentAlert = ({ login, ended, plan, onSubscribe }: PaymentAlertProps) => {
  const { t } = useTranslation("projects");
  const { date } = useBillingFormat();
  const { checkout } = usePaymentPages(login);
  if (ended)
    return (
      <AlertMessage
        compact
        w="full"
        status="warning"
        title={t("plan.paused", { defaultValue: "Syncing is paused" })}
        endElement={
          <Button onClick={onSubscribe}>
            {plan.state === "ended"
              ? t("plan.subscribeAgain", { defaultValue: "Subscribe again" })
              : t("plan.subscribe", { defaultValue: "Subscribe" })}
          </Button>
        }
      >
        {t("plan.pausedEffect", { defaultValue: "Every device keeps its projects." })}
      </AlertMessage>
    );
  if (plan.state !== "late") return null;
  const failed = t("plan.paymentFailed", { defaultValue: "Payment failed" });
  const paused = t("plan.latePaused", { defaultValue: "Payment failed. Syncing is paused." });
  const effect = (pausesOn: string) =>
    isPast(pausesOn)
      ? paused
      : t("plan.late", { defaultValue: "Payment failed. Syncing pauses on {{date}}.", date: date(pausesOn) });
  return (
    <AlertMessage
      compact
      w="full"
      status={checkout.error ? "error" : "warning"}
      title={checkout.error?.message ?? (plan.pausesOn ? effect(plan.pausesOn) : failed)}
      endElement={
        <Button loading={checkout.isPending} onClick={() => checkout.mutate(plan.usedSeats)}>
          {t("plan.updatePayment", { defaultValue: "Update payment" })}
        </Button>
      }
    />
  );
};
