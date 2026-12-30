import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin } from "@pstdio/sdk/client";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PaymentAlert } from "@/shared/cloud/payment-alert";
import { SeatsDialog } from "@/shared/cloud/seats-dialog";
import { boughtSeats, useBilling } from "@/shared/cloud/use-billing";

/** The seats that this person pays for. Undefined for a Cloud service without payments. */
export const useInviteSeats = (login: DeviceLogin) => {
  const { data: plan } = useBilling(login);
  const [adding, setAdding] = useState(false);
  if (plan?.state !== "active" && plan?.state !== "late") return undefined;
  const count = boughtSeats(plan);
  return {
    plan,
    count,
    free: Math.max(count - plan.usedSeats, 0),
    adding,
    stopAdding: () => setAdding(false),
    /** After a failed payment, the open invoice comes first. */
    add: plan.state === "active" ? () => setAdding(true) : undefined,
  };
};
type InviteSeats = NonNullable<ReturnType<typeof useInviteSeats>>;

export const AddSeats = (props: { login: DeviceLogin; seats: InviteSeats; onAdded: () => void }) => {
  const { login, seats, onAdded } = props;
  return (
    <SeatsDialog
      login={login}
      plan={seats.plan}
      initial={seats.count + 1}
      onChanged={onAdded}
      onClose={seats.stopAdding}
    />
  );
};

const useAddLabel = () => {
  const { t } = useTranslation("projects");
  return t("invite.addSeats", { defaultValue: "Add seats" });
};

export const FreeSeats = ({ seats }: { seats: InviteSeats }) => {
  const { t } = useTranslation("projects");
  const addLabel = useAddLabel();
  return (
    <HStack justify="space-between">
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("invite.freeSeats", {
          defaultValue: "{{free}} of {{seats}} seats are free.",
          free: seats.free,
          seats: seats.count,
        })}
      </Text>
      {seats.add && (
        <Button size="xs" variant="outline" onClick={seats.add}>
          {addLabel}
        </Button>
      )}
    </HStack>
  );
};

/** Takes the place of the link while every seat is used. */
export const NoFreeSeat = (props: { login: DeviceLogin; seats: InviteSeats; onClose: () => void }) => {
  const { login, seats, onClose } = props;
  const { t } = useTranslation("projects");
  const addLabel = useAddLabel();
  return (
    <>
      <Dialog.Body>
        <Stack gap="md">
          <Text>
            {t("invite.noFreeSeat", {
              defaultValue: "All {{seats}} seats are used. Add a seat to invite more people.",
              seats: seats.count,
            })}
          </Text>
          <PaymentAlert login={login} ended={false} plan={seats.plan} onSubscribe={() => {}} />
        </Stack>
      </Dialog.Body>
      <Dialog.Footer>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t("cloudPlace.cancel", { defaultValue: "Cancel" })}
        </Button>
        {seats.add && (
          <Button size="sm" variant="primary" onClick={seats.add}>
            {addLabel}
          </Button>
        )}
      </Dialog.Footer>
    </>
  );
};
