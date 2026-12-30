import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus, BillingStatus, DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, DeleteConfirmationModal, ReadErrorRecovery, SettingsGroup, SettingsRow } from "@pstdio/ui";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { hasEnded, PaymentAlert } from "@/shared/cloud/payment-alert";
import { PlanOffer, useTaxNote } from "@/shared/cloud/plan-offer";
import { SeatsDialog } from "@/shared/cloud/seats-dialog";
import { SubscribeDialog } from "@/shared/cloud/subscribe-dialog";
import {
  boughtSeats,
  useBilling,
  useBillingFormat,
  useCancellation,
  usePaymentPages,
} from "@/shared/cloud/use-billing";

const Costs = ({ login, plan }: { login: DeviceLogin; plan: BillingStatus }) => {
  const { t } = useTranslation("projects");
  const { price, date } = useBillingFormat();
  const taxNote = useTaxNote();
  const [changing, setChanging] = useState(false);
  const title = plan.nextPayment
    ? t("plan.nextPayment", { defaultValue: "Next payment on {{date}}", date: date(plan.nextPayment) })
    : t("plan.title", { defaultValue: "Plan" });
  return (
    <SettingsGroup title={title}>
      {plan.lines.map(({ kind, count, amount, total }) => (
        <SettingsRow
          key={kind}
          label={t("plan.seats", { defaultValue: "Seats" })}
          description={t("plan.seatsUsed", {
            defaultValue: "{{used}} of {{seats}} used. Someone in several of your teams uses one.",
            used: plan.usedSeats,
            seats: count,
          })}
        >
          <HStack gap="md">
            <Text color="fg.muted">
              {count} × {price(plan, amount)}
            </Text>
            <Text minW="12" textAlign="end">
              {price(plan, total)}
            </Text>
            {plan.state === "active" && (
              <Button size="xs" variant="outline" onClick={() => setChanging(true)}>
                {t("plan.change", { defaultValue: "Change" })}
              </Button>
            )}
          </HStack>
        </SettingsRow>
      ))}
      <SettingsRow label={t("plan.total", { defaultValue: "Total" })} description={taxNote(plan)}>
        <Text textStyle="label/M/medium">{price(plan, plan.total)}</Text>
      </SettingsRow>
      {changing && (
        <SeatsDialog login={login} plan={plan} initial={boughtSeats(plan)} onClose={() => setChanging(false)} />
      )}
    </SettingsGroup>
  );
};

const Subscription = ({ login, plan }: { login: DeviceLogin; plan: BillingStatus }) => {
  const { t } = useTranslation("projects");
  const { date } = useBillingFormat();
  const { portal } = usePaymentPages(login);
  const cancellation = useCancellation(login);
  const [canceling, setCanceling] = useState(false);
  const error = portal.error ?? cancellation.error;
  const staysOnDevices = t("plan.staysOnDevices", { defaultValue: "Your projects stay on every device." });
  const cancelLabel = t("plan.cancel", { defaultValue: "Cancel subscription" });
  return (
    <SettingsGroup title={t("plan.subscription", { defaultValue: "Subscription" })}>
      <SettingsRow label={t("plan.paymentMethod", { defaultValue: "Payment method and invoices" })}>
        <Button size="xs" variant="outline" loading={portal.isPending} onClick={() => portal.mutate()}>
          {t("plan.open", { defaultValue: "Open" })}
          <ExternalLink size={14} aria-hidden />
        </Button>
      </SettingsRow>
      {plan.endsOn ? (
        <SettingsRow
          label={t("plan.endsOn", { defaultValue: "Ends on {{date}}", date: date(plan.endsOn) })}
          description={staysOnDevices}
        >
          <Button
            size="xs"
            variant="outline"
            loading={cancellation.isPending}
            onClick={() => cancellation.mutate(false)}
          >
            {t("plan.keep", { defaultValue: "Keep subscription" })}
          </Button>
        </SettingsRow>
      ) : (
        <SettingsRow label={cancelLabel} description={staysOnDevices}>
          <Button size="xs" variant="outline" loading={cancellation.isPending} onClick={() => setCanceling(true)}>
            {t("cloudPlace.cancel", { defaultValue: "Cancel" })}
          </Button>
        </SettingsRow>
      )}
      {error && <AlertMessage compact status="error" title={error.message} />}
      {canceling && (
        <DeleteConfirmationModal
          open
          onClose={() => setCanceling(false)}
          onDelete={() => cancellation.mutate(true)}
          headline={t("plan.confirmCancel", { defaultValue: "Cancel Prompt Studio Cloud?" })}
          notificationText={
            plan.nextPayment
              ? t("plan.cancelEffect", {
                  defaultValue: "Syncing stops on {{date}} for you and your teams. Your projects stay on every device.",
                  date: date(plan.nextPayment),
                })
              : staysOnDevices
          }
          buttonText={cancelLabel}
        />
      )}
    </SettingsGroup>
  );
};

/** The person's own subscription. It is empty for people who do not pay and for services without payments. */
export const CloudPlan = ({ login, account }: { login: DeviceLogin; account: AccountStatus }) => {
  const { t } = useTranslation("projects");
  const { data: plan, error, refetch } = useBilling(login);
  const [subscribing, setSubscribing] = useState(false);
  if (!plan)
    return error ? (
      <ReadErrorRecovery title={error.message} retry={() => void refetch()} retryLabel={t("opening.retry")} />
    ) : null;
  const pays = plan.state === "active" || plan.state === "late";
  const ended = hasEnded(account, plan);
  if (!pays && !ended && account.features?.relay) return null;
  return (
    <Stack gap="md">
      <PaymentAlert login={login} ended={ended} plan={plan} onSubscribe={() => setSubscribing(true)} />
      {pays ? (
        <>
          <Costs login={login} plan={plan} />
          <Subscription login={login} plan={plan} />
        </>
      ) : (
        <PlanOffer plan={plan} />
      )}
      {!pays && !ended && (
        <Button size="sm" variant="primary" alignSelf="start" onClick={() => setSubscribing(true)}>
          {t("plan.subscribe", { defaultValue: "Subscribe" })}
        </Button>
      )}
      {subscribing && (
        <SubscribeDialog
          login={login}
          goal={{ kind: "plan" }}
          onSubscribed={() => {}}
          onClose={() => setSubscribing(false)}
        />
      )}
    </Stack>
  );
};
