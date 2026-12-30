import { Button, CloseButton, HStack, Input, Spinner, Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, ScopedDialog as Dialog, Portal, SettingsContentSkeleton } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { createTeam } from "./create-team";
import { PlanOffer } from "./plan-offer";
import { SeatField, useNewSeats } from "./seat-field";
import { useBilling, useBillingFormat, usePaymentPages } from "./use-billing";

/** What the person wanted to do. It happens after the payment. A team without an ID is created first. */
export type SubscribeGoal = { kind: "plan" } | { kind: "devices" } | { kind: "team"; teamId?: string };

interface SubscribeDialogProps {
  login: DeviceLogin;
  goal: SubscribeGoal;
  onSubscribed: (goal: SubscribeGoal) => void;
  onClose: () => void;
}

const useTitle = (goal: SubscribeGoal) => {
  const { t } = useTranslation("projects");
  const titles = {
    plan: t("plan.subscribeTitle", { defaultValue: "Subscribe to Prompt Studio Cloud" }),
    devices: t("plan.syncTitle", { defaultValue: "Sync on all your devices" }),
    team: t("plan.shareTitle", { defaultValue: "Share with a team" }),
  };
  return titles[goal.kind];
};

/** Opens at the action that needs Cloud, waits for the payment in the browser, and then finishes that action. */
export const SubscribeDialog = ({ login, goal, onSubscribed, onClose }: SubscribeDialogProps) => {
  const { t } = useTranslation("projects");
  const { price } = useBillingFormat();
  const title = useTitle(goal);
  const { checkout } = usePaymentPages(login);
  const [name, setName] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const [paying, setPaying] = useState(false);
  const { data: plan, error, refetch } = useBilling(login, { waiting: paying });
  // Sharing needs a seat for at least one more person.
  const newSeats = useNewSeats(plan, goal.kind === "team" ? 2 : 1);
  const namesTeam = goal.kind === "team" && !goal.teamId;
  const ready = !paying && Boolean(plan) && newSeats.valid && (!namesTeam || Boolean(name.trim()));
  const finish = useMutation({
    networkMode: "always",
    async mutationFn() {
      const { login: current } = await getDashboardAccountStatusQuery().refresh();
      if (current?.accountId !== login.accountId || current.managerOrigin !== login.managerOrigin)
        throw new Error(t("plan.accountChanged", { defaultValue: "Another person signed in. Nothing was changed." }));
      return namesTeam ? { kind: "team" as const, teamId: (await createTeam(login, name)).accountId } : goal;
    },
    onSuccess(done) {
      onClose();
      onSubscribed(done);
    },
  });
  const paid = paying && plan?.state === "active";
  const pay = () => {
    if (plan?.state === "active") return setPaying(true);
    checkout.mutate(newSeats.seats, { onSuccess: () => setPaying(true) });
  };
  const { mutate: finishGoal, isIdle } = finish;
  useEffect(() => {
    if (paid && isIdle) finishGoal();
  }, [paid, isIdle, finishGoal]);
  // Cloud already creates the team or moves the project, so closing could no longer stop it.
  const finishing = paid && !finish.error;
  const failure = finish.error ?? checkout.error ?? error;

  return (
    <Dialog.Root
      open
      size="sm"
      placement="center"
      initialFocusEl={() => nameInput.current}
      onOpenChange={({ open }) => !open && !finishing && onClose()}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content asChild>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (ready) pay();
              }}
            >
              <Dialog.Header>
                <Dialog.Title>{title}</Dialog.Title>
                <Dialog.CloseTrigger asChild>
                  <CloseButton
                    size="sm"
                    disabled={finishing}
                    aria-label={t("cloudPlace.close", { defaultValue: "Close" })}
                  />
                </Dialog.CloseTrigger>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="md">
                  {paying && !finish.error && (
                    <HStack gap="sm" role="status">
                      <Spinner size="sm" />
                      <Text>
                        {paid
                          ? t("plan.finishing", { defaultValue: "Turning on Cloud…" })
                          : t("plan.finishPaying", { defaultValue: "Finish paying in your browser" })}
                      </Text>
                    </HStack>
                  )}
                  {!paying && namesTeam && (
                    <Input
                      ref={nameInput}
                      aria-label={t("cloudPlace.teamName", { defaultValue: "Team name" })}
                      placeholder={t("cloudPlace.teamName", { defaultValue: "Team name" })}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                  {!paying && !plan && !error && <SettingsContentSkeleton />}
                  {!paying && plan && (
                    <>
                      <PlanOffer plan={plan} />
                      <SeatField {...newSeats.field} />
                      <HStack justify="space-between">
                        <Text textStyle="label/M/medium">{t("plan.today", { defaultValue: "Today" })}</Text>
                        <Text textStyle="label/M/medium">{newSeats.valid && price(plan, newSeats.total)}</Text>
                      </HStack>
                    </>
                  )}
                  {failure && <AlertMessage compact status="error" title={failure.message} />}
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" disabled={finishing} onClick={onClose}>
                  {t("cloudPlace.cancel", { defaultValue: "Cancel" })}
                </Button>
                {finish.error && (
                  <Button size="sm" variant="primary" onClick={() => finish.mutate()}>
                    {t("opening.retry")}
                  </Button>
                )}
                {paying && !paid && (
                  <Button size="sm" variant="outline" loading={checkout.isPending} onClick={pay}>
                    {t("plan.openPageAgain", { defaultValue: "Open the payment page again" })}
                    <ExternalLink size={14} aria-hidden />
                  </Button>
                )}
                {!paying && !plan && error && (
                  <Button size="sm" variant="outline" onClick={() => void refetch()}>
                    {t("opening.retry")}
                  </Button>
                )}
                {!paying && plan && (
                  <Button type="submit" size="sm" variant="primary" loading={checkout.isPending} disabled={!ready}>
                    {t("plan.continue", { defaultValue: "Continue to payment" })}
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
