import { Badge, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { AlertTriangle, Gauge } from "lucide-react";
import { formatPercent, formatResetIn, providerSeverity } from "../format";
import { quotaSeries } from "../quota-history";
import type { ProviderQuotas, QuotaLimit } from "../shared";
import { useT } from "../translations";
import { QuotaHistoryChart } from "./quota-history-chart";
import { QuotaIcon } from "./quota-icon";

interface QuotaListProps {
  providers: ProviderQuotas[];
  detailed: boolean;
  now: number;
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
  const reset = formatResetIn(limit.resetsAt, now);
  return (
    <Stack gap="sm" minW="0">
      <HStack justify="space-between" align="baseline" color="fg.muted" textStyle="paragraph/XS/regular" gap="xs">
        <HStack align="baseline" gap="xs" minW="0">
          <Text truncate title={limit.label}>
            {limit.label}
          </Text>
          <Text flexShrink="0">{t("details.left", "{{percent}} left", { percent: formatPercent(limit) })}</Text>
        </HStack>
        {reset && <Text flexShrink="0">{t("details.resetsIn", "Resets in {{time}}", { time: reset })}</Text>}
      </HStack>
      {detailed ? (
        <QuotaHistoryChart
          provider={provider.label}
          label={limit.label}
          {...quotaSeries(limit, provider.checkedAt, now)}
        />
      ) : (
        <Progress.Root value={limit.remainingPercent} size="xs">
          <Progress.Track aria-label={limit.label}>
            <Progress.Range />
          </Progress.Track>
        </Progress.Root>
      )}
    </Stack>
  );
};

export const QuotaList = ({ providers, detailed, now }: QuotaListProps) => {
  const t = useT();
  if (!providers.length) {
    return <EmptyState icon={<Gauge />} title={t("details.noHarness", "No enabled harnesses report quotas")} />;
  }
  return (
    <Stack as="ul" role="list" gap="0" listStyleType="none" m="0" p="0" divideY="1px" divideColor="border.subtle">
      {providers.map((provider) => {
        const severity = providerSeverity(provider, now);
        return (
          <Stack as="li" key={provider.id} gap="sm" py="md">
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
              <Stack gap="md" minW="0">
                {provider.limits.map((limit) => (
                  <Limit key={limit.id} limit={limit} provider={provider} detailed={detailed} now={now} />
                ))}
              </Stack>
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
