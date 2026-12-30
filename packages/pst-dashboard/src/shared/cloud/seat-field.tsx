import { HStack, Stack, Text } from "@chakra-ui/react";
import type { BillingStatus } from "@pstdio/sdk/client";
import { NumberInputField, NumberInputRoot } from "@pstdio/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const mostSeats = 1000;

export const isSeatCount = (seats: number, used: number) =>
  Number.isInteger(seats) && seats >= used && seats <= mostSeats;

/** The seats for a new subscription, before the person pays. `least` is only where the number starts. */
export const useNewSeats = (plan: BillingStatus | null | undefined, least: number) => {
  const [chosen, setChosen] = useState<string>();
  const used = plan?.usedSeats ?? 1;
  const value = chosen ?? String(Math.max(used, least));
  const seats = Number(value);
  const price = plan?.lines.find(({ kind }) => kind === "seat")?.amount ?? 0;
  return { field: { value, used, onChange: setChosen }, seats, total: seats * price, valid: isSeatCount(seats, used) };
};

interface SeatFieldProps {
  /** What the person typed. It can be empty while they type. */
  value: string;
  /** The people who have a seat now. There are never fewer seats than that. */
  used: number;
  onChange: (value: string) => void;
}

export const SeatField = ({ value, used, onChange }: SeatFieldProps) => {
  const { t } = useTranslation("projects");
  const label = t("plan.seats", { defaultValue: "Seats" });
  return (
    <HStack justify="space-between" gap="md">
      <Stack gap="0">
        <Text textStyle="label/M/medium">{label}</Text>
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("plan.seatsEffect", { defaultValue: "One for you and one for each person in your teams." })}
        </Text>
      </Stack>
      <NumberInputRoot
        size="sm"
        w="20"
        flexShrink="0"
        value={value}
        min={used}
        max={mostSeats}
        formatOptions={{ maximumFractionDigits: 0, useGrouping: false }}
        onValueChange={(change) => onChange(change.value)}
      >
        <NumberInputField aria-label={label} />
      </NumberInputRoot>
    </HStack>
  );
};
