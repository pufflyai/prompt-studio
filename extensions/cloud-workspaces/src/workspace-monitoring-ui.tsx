import { isLocalizedString } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { FileText, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { historyRanges } from "./workspace-history-range";
import "./workspace-monitoring.css";

export type Translate = (key: string, fallback: string, args?: Record<string, unknown>) => string;

export function monitoringFormat(locale: string, t: Translate) {
  const unavailable = t("cloud-workspaces.monitoring-unavailable", "Unavailable");
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "code" });
  const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return {
    number,
    money: (value: number | null) => (value === null ? unavailable : money.format(value)),
    hours: (value: number | null) =>
      value === null
        ? unavailable
        : t("cloud-workspaces.monitoring-hours", "{{hours}} h", {
            hours: value > 0 && value < 360_000 ? `<${number.format(0.1)}` : number.format(value / 3_600_000),
          }),
    date,
  };
}

export function MonitoringRangeControl(props: { range: string; onChange(value: string): void; t: Translate }) {
  const { range, onChange, t } = props;
  return (
    <RadioGroup
      aria-label={t("cloud-workspaces.time-range", "Time range")}
      className="workspace-monitoring-range"
      value={range}
      onValueChange={(value) => {
        if (value !== null) onChange(value);
      }}
    >
      {historyRanges.map(({ label, value, localizedLabel }) => (
        <Radio key={value} value={value} className="workspace-monitoring-range-option">
          {isLocalizedString(localizedLabel) ? t(localizedLabel.$l10n, label) : label}
        </Radio>
      ))}
    </RadioGroup>
  );
}

export function Metric(props: { label: string; value: string }) {
  const { label, value } = props;
  return (
    <div className="workspace-monitoring-card">
      <p className="workspace-monitoring-label">{label}</p>
      <p className="workspace-monitoring-value">{value}</p>
    </div>
  );
}

export function MonitoringError(props: { message: string; retry?: () => void; dismiss?: () => void; t: Translate }) {
  const { message, retry, dismiss, t } = props;
  return (
    <div role="status" className="workspace-monitoring-error">
      <p style={{ overflowWrap: "anywhere" }}>{message}</p>
      {(retry || dismiss) && (
        <div style={{ display: "flex", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
          {retry && (
            <Button data-size="xs" onClick={retry}>
              {t("cloud-workspaces.monitoring-retry", "Retry")}
            </Button>
          )}
          {dismiss && (
            <Button data-size="xs" data-variant="ghost" onClick={dismiss}>
              {t("cloud-workspaces.monitoring-dismiss", "Dismiss")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function MonitoringAction(props: { icon: "refresh" | "file-text"; label: string; onClick(): void }) {
  const { icon, label, onClick } = props;
  const Icon = icon === "refresh" ? RefreshCw : FileText;
  return (
    <Tooltip type="description">
      <TooltipTrigger
        render={
          <Button aria-label={label} data-variant="ghost" data-size="xs" onClick={onClick}>
            <Icon size={14} aria-hidden />
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function MonitoringScrollArea({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="workspace-monitoring-scroll">
      <ScrollAreaViewport>
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
}
