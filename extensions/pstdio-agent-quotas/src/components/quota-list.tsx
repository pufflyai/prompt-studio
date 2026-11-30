import { Badge, Grid, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { AlertTriangle, Gauge } from "lucide-react";
import { formatPercent, formatResetIn, limitSeverity, providerSeverity } from "../format";
import { quotaSeries } from "../quota-history";
import type { ProviderQuotas, QuotaLimit } from "../shared";
import { useT } from "../translations";
import { QuotaHistoryChart } from "./quota-history-chart";
import { QuotaIcon } from "./quota-icon";

interface QuotaListProps {
  providers: ProviderQuotas[];
  detailed: boolean;
  now: number;
  dashboard?: boolean;
}

const Limit = ({
  limit,
  provider,
  detailed,
  now,
}: {
  limit: QuotaLimit;
  provider: ProviderQuotas;
  detailed: boolean;
  now: number;
}) => {
  const t = useT();
  const severity = limitSeverity(limit, Date.parse(provider.checkedAt), now);
  const reset = formatResetIn(limit.resetsAt, now);
  const palette = { error: "red", warning: "orange", ok: "blue" }[severity];
  return (
    <Stack gap="xs" minW="0">
      <Progress.Root value={limit.remainingPercent} size="sm" colorPalette={palette}>
        <HStack justify="space-between" gap="xs">
          <Progress.Label textStyle="paragraph/S/regular">{limit.label}</Progress.Label>
          <Text textStyle="mono/XS" flexShrink="0">
            {t("details.left", "{{percent}} left", { percent: formatPercent(limit) })}
          </Text>
        </HStack>
        <Progress.Track aria-label={limit.label}>
          <Progress.Range />
        </Progress.Track>
      </Progress.Root>
      {!detailed && reset && (
        <Text textStyle="paragraph/XS/regular" color="fg.muted">
          {t("details.resetsIn", "Resets in {{time}}", { time: reset })}
        </Text>
      )}
      {detailed && (
        <QuotaHistoryChart
          provider={provider.label}
          label={limit.label}
          resetsAt={limit.resetsAt}
          {...quotaSeries(limit, provider.checkedAt, now)}
        />
      )}
    </Stack>
  );
};

export const QuotaList = ({ providers, detailed, now, dashboard }: QuotaListProps) => {
  const t = useT();
  if (!providers.length) {
    return <EmptyState icon={<Gauge />} title={t("details.noHarness", "No enabled harnesses report quotas")} />;
  }
  return (
    <Stack as="ul" gap="md" listStyleType="none" m="0" p="0">
      {providers.map((provider) => {
        const severity = providerSeverity(provider, now);
        return (
          <Stack as="li" key={provider.id} gap="sm" p="md" borderWidth="1px" borderColor="border" borderRadius="xs">
            <HStack gap="xs">
              <QuotaIcon name={provider.icon ?? "terminal"} />
              <Text textStyle="paragraph/M/medium" flex="1">
                {provider.label}
              </Text>
              {severity !== "ok" && (
                <Badge colorPalette={severity === "error" ? "red" : "orange"}>
                  <AlertTriangle size={12} />
                  {severity === "error" ? t("details.critical", "Critical") : t("details.warning", "At risk")}
                </Badge>
              )}
            </HStack>
            {provider.status === "available" ? (
              <Grid
                gap="md"
                templateColumns={
                  dashboard ? { base: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" } : "minmax(0, 1fr)"
                }
              >
                {provider.limits.map((limit) => (
                  <Limit key={limit.id} limit={limit} provider={provider} detailed={detailed} now={now} />
                ))}
              </Grid>
            ) : (
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                {provider.message ?? t("details.noData", "No quota data for this sign-in.")}
              </Text>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
};
