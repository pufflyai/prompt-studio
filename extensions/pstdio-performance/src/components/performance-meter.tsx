import type { PerformanceSnapshot } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { Gauge, TriangleAlert } from "lucide-react";
import { formatBytes, formatCpu, formatMs } from "../format";
import { type PerformanceHistory, performanceHistory } from "../performance-history";
import { useTranslations } from "../translations";
import { FrameRateBars, frameRateColor } from "./frame-rate-bars";
import { MetricBars } from "./metric-bars";

// The last 12 seconds of frame rate, as before, beside the last 12 seconds of backend replies.
const RECENT_SECONDS = 12;
const RECENT_SAMPLES = 6;

// The backend's recent replies, latest response time, CPU and memory.
const BackendReadout = (props: { history: PerformanceHistory }) => {
  const { history } = props;
  const { t } = useTranslations();
  const latest = history.response.at(-1);
  const backend = history.backend.at(-1);
  return (
    <div
      data-testid="performance-status-backend"
      style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}
    >
      <div style={{ width: "calc(var(--ui-spacing) * 8)" }}>
        <MetricBars
          series={[
            history.response.map((point) => ({
              value: point.durationMs,
              flag: point.missed ? "warning" : undefined,
            })),
          ]}
          colors={["var(--pstdio-fg-disabled)"]}
          count={RECENT_SAMPLES}
          compact
        />
      </div>
      {history.connection === "reconnecting" ? (
        <span className="performance-numeral performance-warning">{t("popover.reconnecting", "Reconnecting")}</span>
      ) : (
        <span className="performance-numeral">{latest?.durationMs == null ? "– ms" : formatMs(latest.durationMs)}</span>
      )}
      {backend?.cpuPercent == null ? null : (
        <span className="performance-numeral">{`CPU ${formatCpu(backend.cpuPercent)}`}</span>
      )}
      {backend?.memoryBytes == null ? null : (
        <span className="performance-numeral">{formatBytes(backend.memoryBytes)}</span>
      )}
    </div>
  );
};

interface PerformanceMeterProps {
  snapshot: PerformanceSnapshot;
}

// The trailing status bar meter. The host opens the details popover when it is clicked.
export const PerformanceMeter = (props: PerformanceMeterProps) => {
  const { snapshot } = props;
  const { t } = useTranslations();
  const current = snapshot.frameRate.at(-1);
  const sustained = snapshot.processes.find((process) => process.sustainedHighCpu);
  const history = performanceHistory(snapshot);

  return (
    // The host's status item owns focus and opening; the button only shows that the meter is clickable.
    <Button
      data-variant="ghost"
      className="performance-status-meter"
      tabIndex={-1}
      data-testid="performance-status-item"
      aria-label={t("popover.statusLabel", "Frame rate {{fps}} fps. Show performance details.", {
        fps: current ?? "–",
      })}
    >
      {sustained || history.connection === "reconnecting" ? (
        <span style={{ display: "inline-flex", color: "var(--pstdio-fg-warning)" }}>
          <TriangleAlert size={14} />
        </span>
      ) : (
        <Gauge size={14} />
      )}
      <FrameRateBars buckets={snapshot.frameRate} count={RECENT_SECONDS} compact />
      <span
        className="performance-numeral"
        style={{ color: frameRateColor(current) }}
        data-testid="performance-status-fps"
      >
        {current === undefined ? "– fps" : `${current} fps`}
      </span>
      {sustained ? (
        <span className="performance-numeral performance-warning">{`CPU ${sustained.averageCpuPercent}%`}</span>
      ) : null}
      {history.connection === "unavailable" ? null : <BackendReadout history={history} />}
    </Button>
  );
};

// Shown while monitoring is off. Selecting it opens the details, where monitoring is switched on.
export const PerformanceMeterOff = () => {
  const { t } = useTranslations();
  return (
    <Button
      data-variant="ghost"
      className="performance-status-meter performance-faint"
      tabIndex={-1}
      data-testid="performance-status-item"
      aria-label={t("meter.offLabel", "Performance monitoring is off. Show performance details.")}
    >
      <Gauge size={14} />
      <span className="performance-numeral">{t("meter.off", "Off")}</span>
    </Button>
  );
};
