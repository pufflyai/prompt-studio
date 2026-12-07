/* biome-ignore-all lint/a11y/noRedundantRoles: Safari preserves list semantics with an explicit role when markers are hidden. */
import { Button } from "@ui-sdk/react/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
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
          <span className="quota-limit-label" title={limit.label}>
            {limit.label}
          </span>
          <span className="quota-limit-count">{leftLabel}</span>
        </div>
        {resetLabel && <span className="quota-limit-count">{resetLabel}</span>}
      </div>
      <Progress aria-label={limit.label} value={limit.remainingPercent} className="quota-progress">
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </Progress>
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
    <li className="quota-provider" aria-labelledby={nameId}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
        <QuotaIcon name={provider.icon ?? "terminal"} />
        <h3 id={nameId}>{provider.label}</h3>
        {severity !== "ok" && (
          <span className="quota-severity" data-severity={severity}>
            <AlertTriangle size={12} />
            {severity === "error" ? t("details.critical", "Critical") : t("details.warning", "At risk")}
          </span>
        )}
        {available && (
          <Tooltip>
            <TooltipTrigger
              render={<Button data-size="2xs" data-variant={detailed ? "subtle" : "ghost"} />}
              aria-label={t("details.toggleCharts", "Quota charts for {{provider}}", { provider: provider.label })}
              aria-pressed={detailed}
              aria-controls={readingsId}
              onClick={() => onToggleDetails(provider.id)}
            >
              <ChartLine size={16} aria-hidden />
            </TooltipTrigger>
            <TooltipContent>
              {detailed ? t("details.showOverview", "Overview") : t("details.showDetails", "Detailed view")}
            </TooltipContent>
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
        <p className="quota-message">{provider.message ?? t("details.noData", "No quota data for this sign-in.")}</p>
      )}
    </li>
  );
};

export const QuotaList = (props: QuotaListProps) => {
  const { providers, detailedProvider, onToggleDetails, now } = props;
  const t = useT();
  if (!providers.length) {
    return (
      <div className="quota-empty">
        <Gauge aria-hidden />
        <p>{t("details.noHarness", "No enabled harnesses report quotas")}</p>
      </div>
    );
  }
  return (
    <ul className="quota-list" role="list">
      {providers.map((provider) => (
        <ProviderSection
          key={provider.id}
          provider={provider}
          detailed={provider.id === detailedProvider}
          onToggleDetails={onToggleDetails}
          now={now}
        />
      ))}
    </ul>
  );
};
