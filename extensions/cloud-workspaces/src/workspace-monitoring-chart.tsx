import { Button } from "@ui-sdk/react/button";
import { useEffect, useRef, useState } from "react";
import type { WorkspaceActivity } from "./workspace-history";
import { drawWorkspaceHistory } from "./workspace-history-chart";
import type { MonitoringClient } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface ActivityChartProps extends Pick<WorkspaceActivity, "points" | "peak"> {
  locale: string;
  t: Translate;
}

export function ActivityChart({ points, peak, locale, t }: ActivityChartProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cursor, setCursor] = useState<number>();
  const selected = Math.min(cursor ?? points.length - 1, points.length - 1);
  const point = points[selected];
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => drawWorkspaceHistory(element, points, peak, selected, locale);
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [points, peak, selected, locale]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <canvas
        className="workspace-monitoring-history"
        ref={canvas}
        tabIndex={0}
        role="img"
        aria-label={t("cloud-workspaces.history-accessible-plot", "Running workspaces over time")}
        aria-describedby="monitoring-activity-point"
        onPointerMove={(event) => {
          const first = points[0];
          const last = points.at(-1);
          if (!first || !last) return;
          const position = (event.nativeEvent.offsetX - 36) / (event.currentTarget.clientWidth - 54);
          const time = first.time + position * (last.time - first.time);
          setCursor(
            Math.max(
              0,
              points.findLastIndex((value) => value.time <= time),
            ),
          );
        }}
        onPointerLeave={() => setCursor(undefined)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setCursor(Math.min(points.length - 1, Math.max(0, selected + (event.key === "ArrowLeft" ? -1 : 1))));
        }}
      />
      <p id="monitoring-activity-point" aria-live="polite" className="workspace-monitoring-label">
        {point &&
          `${new Date(point.time).toLocaleString(locale)} · ${t("cloud-workspaces.history-running-count", "{{count}} running", { count: point.count })}`}
      </p>
    </div>
  );
}

type Bucket = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-summary"]>>["buckets"][number];

export function CostChart({ buckets, locale, t }: { buckets: Bucket[]; locale: string; t: Translate }) {
  const [index, setIndex] = useState(buckets.length - 1);
  const bucket = buckets[index];
  const format = monitoringFormat(locale, t);
  const max = Math.max(0.01, ...buckets.map(({ costUsd }) => costUsd ?? 0));
  const coverage = (runtime: number) =>
    runtime > 0
      ? t("cloud-workspaces.monitoring-missing-rates", "{{runtime}} without a rate", { runtime: format.hours(runtime) })
      : "";

  if (!bucket) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <div
        className="workspace-monitoring-cost"
        style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}
      >
        {buckets.map(({ from, costUsd, unpricedRuntimeMs }, index) => (
          <Button
            key={from}
            type="button"
            className="workspace-monitoring-cost-column"
            data-variant="ghost"
            aria-label={[`${format.date.format(from)} · ${format.money(costUsd)}`, coverage(unpricedRuntimeMs)]
              .filter(Boolean)
              .join(" · ")}
            onFocus={() => setIndex(index)}
            onPointerEnter={() => setIndex(index)}
            onClick={() => setIndex(index)}
          >
            <span
              className="workspace-monitoring-cost-bar"
              data-unpriced={unpricedRuntimeMs > 0 || undefined}
              style={{ height: `${((costUsd ?? 0) / max) * 100}%` }}
            />
          </Button>
        ))}
      </div>
      <div className="workspace-monitoring-cost-axis">
        <p>{format.date.format(buckets[0].from)}</p>
        <p>{format.date.format(buckets.at(-1)?.to)}</p>
      </div>
      <p aria-live="polite" className="workspace-monitoring-label">
        {[
          format.date.formatRange(bucket.from, bucket.to),
          format.money(bucket.costUsd),
          coverage(bucket.unpricedRuntimeMs),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}
