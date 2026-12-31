import { Button, CloseButton, HStack, Spinner, Stack, Text } from "@chakra-ui/react";
import type { BillingSeatsQuote, BillingStatus, DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isSeatCount, SeatField } from "./seat-field";
import { boughtSeats, openPaymentPage, useBilling, useBillingFormat, useSeatChange, useSeatCosts } from "./use-billing";

interface SeatsDialogProps {
  login: DeviceLogin;
  plan: BillingStatus;
  /** The number that the dialog starts with. */
  initial: number;
  /** The new number counts now. */
  onChanged?: () => void;
  onClose: () => void;
}

const SeatCosts = ({ plan, quote, more }: { plan: BillingStatus; quote: BillingSeatsQuote; more: boolean }) => {
  const { t } = useTranslation("projects");
  const { price, date } = useBillingFormat();
  const untilPayment = plan.endsOn
    ? t("plan.moreSeatsUntilEnd", {
        defaultValue: "You pay only for the days until your subscription ends on {{date}}.",
        date: date(plan.endsOn),
      })
    : t("plan.moreSeats", { defaultValue: "Today you pay only for the days until your next payment." });
  return (
    <Stack gap="xs">
      {more && (
        <HStack justify="space-between">
          <Text>{t("plan.today", { defaultValue: "Today" })}</Text>
          <Text>{price(plan, quote.dueNow)}</Text>
        </HStack>
      )}
      {plan.nextPayment && (
        <HStack justify="space-between">
          <Text>
            {t("plan.nextPayment", { defaultValue: "Next payment on {{date}}", date: date(plan.nextPayment) })}
          </Text>
          <Text>{price(plan, quote.total)}</Text>
        </HStack>
      )}
      {quote.paidSeats > boughtSeats(plan) && (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("plan.paidSeats", {
            defaultValue: "You already paid for {{seats}} seats this period. Up to {{seats}} cost nothing today.",
            seats: quote.paidSeats,
          })}
        </Text>
      )}
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {more
          ? untilPayment
          : t("plan.fewerSeats", { defaultValue: "The time that you paid for already is not refunded." })}
      </Text>
    </Stack>
  );
};

/** Changes how many people the subscription pays for. It always shows the costs first. */
export const SeatsDialog = ({ login, plan, initial, onChanged, onClose }: SeatsDialogProps) => {
  const { t } = useTranslation("projects");
  const { price } = useBillingFormat();
  const [value, setValue] = useState(String(initial));
  const seats = Number(value);
  const bought = boughtSeats(plan);
  const changes = isSeatCount(seats, plan.usedSeats) && seats !== bought;
  const costs = useSeatCosts(login, seats, changes);
  const change = useSeatChange(login);
  // The bank asked the person to confirm the payment on a page in the browser.
  const confirmPage = change.isPending ? undefined : change.data?.url;
  const confirming = confirmPage !== undefined;
  useBilling(login, { waiting: confirming });
  const confirmed = confirming && bought === seats;
  useEffect(() => {
    if (!confirmed) return;
    onChanged?.();
    onClose();
  }, [confirmed, onChanged, onClose]);
  const more = seats > bought;
  const quote = costs.data;
  const error = change.error ?? costs.error;
  const save = (shown: number) =>
    change.mutate(
      { seats, shown },
      {
        onSuccess({ url }) {
          if (url) return;
          onChanged?.();
          onClose();
        },
      },
    );
  const payLabel = quote?.dueNow
    ? t("plan.pay", { defaultValue: "Pay {{price}}", price: price(plan, quote.dueNow) })
    : t("plan.save", { defaultValue: "Save" });
  return (
    <Dialog.Root open size="sm" placement="center" onOpenChange={({ open }) => !open && !change.isPending && onClose()}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content asChild>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (quote && !change.isPending && !confirming) save(quote.dueNow);
              }}
            >
              <Dialog.Header>
                <Dialog.Title>{t("plan.changeSeats", { defaultValue: "Change seats" })}</Dialog.Title>
                <Dialog.CloseTrigger asChild>
                  <CloseButton
                    size="sm"
                    disabled={change.isPending}
                    aria-label={t("cloudPlace.close", { defaultValue: "Close" })}
                  />
                </Dialog.CloseTrigger>
              </Dialog.Header>
              <Dialog.Body>
                {confirming ? (
                  <HStack gap="sm" role="status">
                    <Spinner size="sm" />
                    <Text>{t("plan.confirmPayment", { defaultValue: "Confirm the payment in your browser" })}</Text>
                  </HStack>
                ) : (
                  <Stack gap="md">
                    <SeatField
                      value={value}
                      used={plan.usedSeats}
                      onChange={(next) => {
                        setValue(next);
                        if (change.error) change.reset();
                      }}
                    />
                    {changes && quote && <SeatCosts plan={plan} quote={quote} more={more} />}
                    {error && <AlertMessage compact status="error" title={error.message} />}
                  </Stack>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" disabled={change.isPending} onClick={onClose}>
                  {confirming
                    ? t("cloudPlace.close", { defaultValue: "Close" })
                    : t("cloudPlace.cancel", { defaultValue: "Cancel" })}
                </Button>
                {confirmPage ? (
                  <Button size="sm" variant="outline" onClick={() => openPaymentPage({ url: confirmPage })}>
                    {t("plan.openPageAgain", { defaultValue: "Open the payment page again" })}
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={!changes || !quote}
                    loading={change.isPending || costs.isFetching}
                  >
                    {payLabel}
                  </Button>
                )}
              </Dialog.Footer>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
