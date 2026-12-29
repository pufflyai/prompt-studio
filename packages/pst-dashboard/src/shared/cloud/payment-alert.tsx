import { Button } from "@chakra-ui/react";
import type { AccountStatus, BillingStatus, DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { useBillingFormat, usePaymentPages } from "./use-billing";

/** An ended subscription changes nothing for someone who still has Cloud another way. */
export const isPaused = (account: AccountStatus, plan?: BillingStatus | null) =>
  plan?.state === "ended" &&
  (!account.features?.relay ||
    Boolean(account.teamAccounts?.some((team) => team.role === "owner" && !team.features.relay)));

interface PaymentAlertProps {
  login: DeviceLogin;
  account: AccountStatus;
  plan: BillingStatus;
  onSubscribe: () => void;
}

export const PaymentAlert = ({ login, account, plan, onSubscribe }: PaymentAlertProps) => {
  const { t } = useTranslation("projects");
  const { date } = useBillingFormat();
  const { checkout } = usePaymentPages(login);
  if (isPaused(account, plan))
    return (
      <AlertMessage
        compact
        w="full"
        status="warning"
        title={t("plan.paused", { defaultValue: "Syncing is paused" })}
        endElement={
          <Button onClick={onSubscribe}>{t("plan.subscribeAgain", { defaultValue: "Subscribe again" })}</Button>
        }
      >
        {t("plan.pausedEffect", { defaultValue: "Every device keeps its projects." })}
      </AlertMessage>
    );
  if (plan.state !== "late") return null;
  return (
    <AlertMessage
      compact
      w="full"
      status={checkout.error ? "error" : "warning"}
      title={
        checkout.error?.message ??
        (plan.pausesOn
          ? t("plan.late", {
              defaultValue: "Payment failed. Syncing pauses on {{date}}.",
              date: date(plan.pausesOn),
            })
          : t("plan.paymentFailed", { defaultValue: "Payment failed" }))
      }
      endElement={
        <Button loading={checkout.isPending} onClick={() => checkout.mutate()}>
          {t("plan.updatePayment", { defaultValue: "Update payment" })}
        </Button>
      }
    />
  );
};
