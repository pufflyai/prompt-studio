import { Box, HStack, Stack, Text } from "@chakra-ui/react";
import type { BillingStatus } from "@pstdio/sdk/client";
import { SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useBillingFormat } from "./use-billing";

export const useTaxNote = () => {
  const { t } = useTranslation("projects");
  return ({ taxIncluded }: BillingStatus) =>
    taxIncluded
      ? t("plan.taxIncluded", { defaultValue: "VAT included" })
      : t("plan.taxAdded", { defaultValue: "VAT is added at payment" });
};

/** The same offer in the subscribe dialog and in the Cloud settings. */
export const PlanOffer = ({ plan }: { plan: BillingStatus }) => {
  const { t } = useTranslation("projects");
  const { price } = useBillingFormat();
  const taxNote = useTaxNote();
  const seat = plan.lines.find(({ kind }) => kind === "seat");
  return (
    <SimpleCard>
      <SimpleCardBody>
        <Stack gap="md">
          {seat && (
            <HStack justify="space-between" align="baseline">
              <HStack gap="xs" align="baseline">
                <Text textStyle="heading/M">{price(plan, seat.amount)}</Text>
                <Text textStyle="label/S/regular" color="fg.muted">
                  {plan.interval === "year"
                    ? t("plan.perPersonYear", { defaultValue: "per person / year" })
                    : t("plan.perPersonMonth", { defaultValue: "per person / month" })}
                </Text>
              </HStack>
              <Text textStyle="label/S/regular" color="fg.muted">
                {taxNote(plan)}
              </Text>
            </HStack>
          )}
          <Stack gap="xs">
            {[
              t("plan.sync", { defaultValue: "Sync projects on all your devices" }),
              t("plan.share", { defaultValue: "Share projects with teams" }),
              t("plan.encrypted", { defaultValue: "Projects are encrypted before they leave your device" }),
            ].map((line) => (
              <HStack key={line} gap="sm" align="start">
                <Box color="fg.success" pt="2xs">
                  <Check size={14} aria-hidden />
                </Box>
                <Text textStyle="paragraph/S/regular">{line}</Text>
              </HStack>
            ))}
          </Stack>
        </Stack>
      </SimpleCardBody>
    </SimpleCard>
  );
};
