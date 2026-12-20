import { Badge, HStack, IconButton, Progress, Stack, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import { AlertTriangle, ChartLine, ChevronDown, ChevronRight, Gauge } from "lucide-react";
import { useId } from "react";
import { formatPercent, formatResetIn, providerSeverity } from "../format";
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
  detailedProvider?: string;
  onToggleDetails(id: string): void;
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
  return (
    <Stack gap="sm" minW="0">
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
      <Progress.Root value={limit.remainingPercent} size="xs">
        <Progress.Track aria-label={limit.label}>
          <Progress.Range />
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
  detailed: boolean;
  onToggleDetails(id: string): void;
  now: number;
}

const ProviderSection = (props: ProviderSectionProps) => {
  const { provider, dashboard, expanded, onToggleSection, detailed, onToggleDetails, now } = props;
  const t = useT();
  const severity = providerSeverity(provider, now);
  const readingsId = useId();
  const nameId = useId();
  const available = provider.status === "available" && provider.limits.length > 0;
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
      <HStack gap="xs">
        <QuotaIcon name={provider.icon ?? "terminal"} />
        <Text id={nameId} textStyle="paragraph/M/medium" flex="1">
          {provider.label}
        </Text>
        {severity !== "ok" && (
          <Badge colorPalette={severity === "error" ? "red" : "orange"}>
            <AlertTriangle size={12} />
            {severity === "error" ? t("details.critical", "Critical") : t("details.warning", "At risk")}
          </Badge>
        )}
        {!dashboard && expanded && available && (
          <Tooltip
            content={detailed ? t("details.showOverview", "Overview") : t("details.showDetails", "Detailed view")}
          >
            <IconButton
              size="2xs"
              variant={detailed ? "subtle" : "ghost"}
              aria-label={t("details.toggleCharts", "Quota charts for {{provider}}", { provider: provider.label })}
              aria-pressed={detailed}
              aria-controls={readingsId}
              onClick={() => onToggleDetails(provider.id)}
            >
              <ChartLine aria-hidden="true" />
            </IconButton>
          </Tooltip>
        )}
        {!dashboard && (
          <IconButton
            size="2xs"
            variant="ghost"
            aria-label={t("details.toggleSection", "Quotas for {{provider}}", { provider: provider.label })}
            aria-expanded={expanded}
            aria-controls={readingsId}
            onClick={() => onToggleSection(provider.id)}
          >
            {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </IconButton>
        )}
      </HStack>
      <Stack id={readingsId} gap="md" minW="0" hidden={!expanded}>
        {expanded &&
          (available ? (
            provider.limits.map((limit) => (
              <Limit key={limit.id} limit={limit} provider={provider} detailed={detailed} now={now} />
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
  const { providers, dashboard, collapsed, onToggleSection, detailedProvider, onToggleDetails, now } = props;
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
          detailed={dashboard || provider.id === detailedProvider}
          onToggleDetails={onToggleDetails}
          now={now}
        />
      ))}
    </Stack>
  );
};
