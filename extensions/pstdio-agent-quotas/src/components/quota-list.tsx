import { Box, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { useId } from "react";
import { formatPercent, formatProjection, formatResetIn, quotaBar } from "../format";
import { quotaSeries } from "../quota-history";
import type { ProviderQuotas, QuotaLimit } from "../shared";
import { useT } from "../translations";
import { QuotaHistoryChart } from "./quota-history-chart";
import { QuotaIcon } from "./quota-icon";

interface QuotaListProps {
  providers: ProviderQuotas[];
  dashboard: boolean;
  now: number;
}

const Limit = (props: { limit: QuotaLimit; provider: ProviderQuotas; detailed: boolean; now: number }) => {
  const { limit, provider, detailed, now } = props;
  const t = useT();
  const reset = formatResetIn(limit.resetsAt, now);
  const leftLabel = t("details.left", "{{percent}} left", { percent: formatPercent(limit) });
  const resetLabel = reset ? t("details.resetsIn", "Resets in {{time}}", { time: reset }) : undefined;
  if (detailed) {
    return (
      <QuotaHistoryChart
        provider={provider.label}
        label={limit.label}
        leftLabel={leftLabel}
        resetLabel={resetLabel}
        {...quotaSeries(limit, provider.checkedAt, now)}
      />
    );
  }
  const { projected, stripedPercent, overflow } = quotaBar(limit, Date.parse(provider.checkedAt), now);
  const solidShare = limit.remainingPercent ? 100 * (1 - stripedPercent / limit.remainingPercent) : 0;
  const fill = overflow ? "fg.error" : "fg";
  const forecast =
    projected === undefined
      ? undefined
      : t("details.projected", "{{percent}}% projected use", { percent: formatProjection(projected) });
  const summary = [leftLabel, forecast, resetLabel].filter(Boolean).join(", ");
  return (
    <Stack gap="xs" minW="0" title={summary}>
      <HStack justify="space-between" align="baseline" color="fg.muted" gap="xs">
        <HStack align="baseline" gap="xs" minW="0">
          <Text textStyle="label/XS" truncate title={limit.label}>
            {limit.label}
          </Text>
          <Text textStyle="label/XS" flexShrink="0">
            {leftLabel}
          </Text>
        </HStack>
        {resetLabel && (
          <Text textStyle="label/XS" flexShrink="0">
            {resetLabel}
          </Text>
        )}
      </HStack>
      <Progress.Root value={limit.remainingPercent} size="sm" striped={stripedPercent > 0}>
        <Progress.Track aria-label={limit.label} aria-valuetext={summary}>
          <Progress.Range
            bgColor={fill}
            justifyContent="start"
            css={{ "--stripe-color": "{colors.bg/60}", "--stripe-size": "{spacing.xs}" }}
          >
            {stripedPercent > 0 && <Box h="full" w={`${solidShare}%`} bg={fill} />}
          </Progress.Range>
        </Progress.Track>
      </Progress.Root>
      {overflow && projected !== undefined && (
        <Text textStyle="label/XS" color="fg.error">
          {t("details.onTrack", "On track for {{percent}}% usage", { percent: formatProjection(projected) })}
        </Text>
      )}
    </Stack>
  );
};

export const hasReadings = (provider: ProviderQuotas) => provider.status === "available" && provider.limits.length > 0;

const ProviderSection = (props: { provider: ProviderQuotas; dashboard: boolean; now: number }) => {
  const { provider, dashboard, now } = props;
  const t = useT();
  const nameId = useId();
  const available = hasReadings(provider);
  return (
    <Stack
      as="li"
      aria-labelledby={nameId}
      gap="sm"
      py="md"
      minW="0"
      px={dashboard ? "md" : undefined}
      borderWidth={dashboard ? "1px" : undefined}
      borderRadius={dashboard ? "xs" : undefined}
      borderColor="border.subtle"
    >
      <HStack gap="xs" justify="space-between" flexWrap="wrap">
        <HStack gap="xs" minW="0">
          <QuotaIcon name={provider.icon ?? "terminal"} />
          <Text minW="0" truncate id={nameId} textStyle="paragraph/M/medium">
            {provider.label}
          </Text>
        </HStack>
        {!available && (
          <Text textStyle="label/XS" color="fg.muted">
            {t("details.noData", "No quota data available.")}
          </Text>
        )}
      </HStack>
      {available && (
        <Stack
          gap="md"
          minW="0"
          display={dashboard ? "grid" : "flex"}
          gridTemplateColumns={dashboard ? "repeat(auto-fit, minmax(min(100%, {sizes.xs}), 1fr))" : undefined}
        >
          {provider.limits.map((limit) => (
            <Limit key={limit.id} limit={limit} provider={provider} detailed={dashboard} now={now} />
          ))}
        </Stack>
      )}
      {!available && provider.message && (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {provider.message}
        </Text>
      )}
    </Stack>
  );
};

export const QuotaList = (props: QuotaListProps) => {
  const { providers, dashboard, now } = props;
  return (
    <Stack
      as="ul"
      role="list"
      gap={dashboard ? "sm" : "0"}
      listStyleType="none"
      m="0"
      p="0"
      pb={dashboard ? "md" : undefined}
      divideY={dashboard ? undefined : "1px"}
      divideColor="border.subtle"
    >
      {providers.map((provider) => (
        <ProviderSection key={provider.id} provider={provider} dashboard={dashboard} now={now} />
      ))}
    </Stack>
  );
};
