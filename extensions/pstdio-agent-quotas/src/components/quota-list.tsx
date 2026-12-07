import { Badge, IconButton, Progress, Stack, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import { AlertTriangle, ChartLine, Gauge } from "lucide-react";
import { useId } from "react";
import { formatPercent, formatResetIn, providerSeverity } from "../format";
import { quotaSeries } from "../quota-history";
import type { ProviderQuotas, QuotaLimit } from "../shared";
import { useT } from "../translations";
import { QuotaHistoryChart } from "./quota-history-chart";
import { QuotaIcon } from "./quota-icon";

interface QuotaListProps {
  providers: ProviderQuotas[];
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
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          color: "var(--ui-muted-foreground)",
          gap: "var(--pstdio-space-md)",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: "var(--pstdio-space-md)", minWidth: 0 }}>
          <Text textStyle="label/XS" truncate title={limit.label}>
            {limit.label}
          </Text>
          <Text textStyle="label/XS" flexShrink="0">
            {leftLabel}
          </Text>
        </div>
        {resetLabel && (
          <Text textStyle="label/XS" flexShrink="0">
            {resetLabel}
          </Text>
        )}
      </div>
      <Progress.Root value={limit.remainingPercent} size="xs">
        <Progress.Track aria-label={limit.label}>
          <Progress.Range />
        </Progress.Track>
      </Progress.Root>
    </div>
  );
};

interface ProviderSectionProps {
  provider: ProviderQuotas;
  detailed: boolean;
  onToggleDetails(id: string): void;
  now: number;
}

const ProviderSection = (props: ProviderSectionProps) => {
  const { provider, detailed, onToggleDetails, now } = props;
  const t = useT();
  const severity = providerSeverity(provider, now);
  const readingsId = useId();
  const nameId = useId();
  const available = provider.status === "available" && provider.limits.length > 0;
  return (
    <Stack as="li" aria-labelledby={nameId} gap="sm" py="md">
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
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
        {available && (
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
      </div>
      {available ? (
        <div
          id={readingsId}
          style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)", minWidth: 0 }}
        >
          {provider.limits.map((limit) => (
            <Limit key={limit.id} limit={limit} provider={provider} detailed={detailed} now={now} />
          ))}
        </div>
      ) : (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {provider.message ?? t("details.noData", "No quota data for this sign-in.")}
        </Text>
      )}
    </Stack>
  );
};

export const QuotaList = (props: QuotaListProps) => {
  const { providers, detailedProvider, onToggleDetails, now } = props;
  const t = useT();
  if (!providers.length) {
    return <EmptyState icon={<Gauge />} title={t("details.noHarness", "No enabled harnesses report quotas")} />;
  }
  return (
    <Stack as="ul" role="list" gap="0" listStyleType="none" m="0" p="0" divideY="1px" divideColor="border.subtle">
      {providers.map((provider) => (
        <ProviderSection
          key={provider.id}
          provider={provider}
          detailed={provider.id === detailedProvider}
          onToggleDetails={onToggleDetails}
          now={now}
        />
      ))}
    </Stack>
  );
};
