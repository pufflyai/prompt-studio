import { Badge, Box, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { AlertTriangle, ChevronDown, ChevronRight, Gauge } from "lucide-react";
import { useId } from "react";
import { formatPercent, formatProjection, formatResetIn, providerSeverity, quotaBar } from "../format";
import { quotaSeries } from "../quota-history";
import type { ProviderQuotas, QuotaLimit } from "../shared";
import { useT } from "../translations";
import { QuotaHistoryChart } from "./quota-history-chart";
import { QuotaIcon } from "./quota-icon";

interface QuotaListProps {
  providers: ProviderQuotas[];
  dashboard: boolean;
  collapsed: string[];
  onToggleSection(id: string): void;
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
    </Stack>
  );
};

interface ProviderSectionProps {
  provider: ProviderQuotas;
  dashboard: boolean;
  expanded: boolean;
  onToggleSection(id: string): void;
  now: number;
}

const ProviderSection = (props: ProviderSectionProps) => {
  const { provider, dashboard, expanded, onToggleSection, now } = props;
  const t = useT();
  const severity = providerSeverity(provider, now);
  const readingsId = useId();
  const nameId = useId();
  const available = provider.status === "available" && provider.limits.length > 0;
  const heading = (
    <>
      <QuotaIcon name={provider.icon ?? "terminal"} />
      <Text as="span" textAlign="start" minW="0" truncate id={nameId} textStyle="paragraph/M/medium" flex="1">
        {provider.label}
      </Text>
      {severity !== "ok" && (
        <Badge colorPalette={severity === "error" ? "red" : "orange"}>
          <AlertTriangle size={12} />
          {severity === "error" ? t("details.critical", "Critical") : t("details.warning", "At risk")}
        </Badge>
      )}
    </>
  );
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
      {dashboard ? (
        <HStack gap="xs">{heading}</HStack>
      ) : (
        <HStack asChild gap="xs" cursor="pointer" color="fg" _hover={{ color: "fg.muted" }}>
          <button
            type="button"
            aria-label={t("details.toggleSection", "Quotas for {{provider}}", { provider: provider.label })}
            aria-expanded={expanded}
            aria-controls={readingsId}
            onClick={() => onToggleSection(provider.id)}
          >
            {heading}
            {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
        </HStack>
      )}
      <Stack id={readingsId} gap="md" minW="0" hidden={!expanded}>
        {expanded &&
          (available ? (
            provider.limits.map((limit) => (
              <Limit key={limit.id} limit={limit} provider={provider} detailed={dashboard} now={now} />
            ))
          ) : (
            <Text textStyle="paragraph/S/regular" color="fg.muted">
              {provider.message ?? t("details.noData", "No quota data for this sign-in.")}
            </Text>
          ))}
      </Stack>
    </Stack>
  );
};

export const QuotaList = (props: QuotaListProps) => {
  const { providers, dashboard, collapsed, onToggleSection, now } = props;
  const t = useT();
  if (!providers.length) {
    return <EmptyState icon={<Gauge />} title={t("details.noHarness", "No enabled harnesses report quotas")} />;
  }
  return (
    <Stack
      as="ul"
      role="list"
      display={dashboard ? "grid" : "flex"}
      gridTemplateColumns={dashboard ? "repeat(auto-fit, minmax(min(100%, {sizes.xs}), 1fr))" : undefined}
      gap={dashboard ? "sm" : "0"}
      listStyleType="none"
      m="0"
      p="0"
      pb={dashboard ? "md" : undefined}
      divideY={dashboard ? undefined : "1px"}
      divideColor="border.subtle"
    >
      {providers.map((provider) => (
        <ProviderSection
          key={provider.id}
          provider={provider}
          dashboard={dashboard}
          expanded={dashboard || !collapsed.includes(provider.id)}
          onToggleSection={onToggleSection}
          now={now}
        />
      ))}
    </Stack>
  );
};
