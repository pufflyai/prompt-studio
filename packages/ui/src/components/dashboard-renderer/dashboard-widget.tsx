import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { type ReactNode, useId } from "react";
import { DataTable } from "@/components/data-table/data-table";
import { SimpleCard } from "@/components/primitives/simple-card";
import { UiScopeActivity } from "@/utils/ui-scope";
import { DashboardChart } from "./dashboard-chart";
import { resolveWidgetColor } from "./dashboard-colors";
import { DashboardRingChart } from "./dashboard-ring-chart";
import { DashboardScatterChart } from "./dashboard-scatter-chart";
import { type DashboardDataSource, type DashboardWidget, widgetLabel } from "./dashboard-types";

interface WidgetCardProps {
  widget: DashboardWidget;
  hidden: boolean;
  source?: DashboardDataSource;
  originalCustomSource?: DashboardDataSource;
  controls?: ReactNode;
}

const customContent = (widget: DashboardWidget, source?: DashboardDataSource) => {
  if (typeof source?.content !== "function") return source?.content;
  return source.content({
    title: widget.title.trim() || undefined,
    description: widget.description,
    color: resolveWidgetColor(widget.color),
    seriesColors: Object.fromEntries(
      Object.entries(widget.seriesColors ?? {}).flatMap(([key, value]) => {
        const color = resolveWidgetColor(value);
        return color ? [[key, color]] : [];
      }),
    ),
  });
};

function WidgetHeading(props: { title: string; description?: string; controls?: ReactNode }) {
  const { title, description, controls } = props;
  if (!title && !description && !controls) return null;
  return (
    <div className="pstdio-widget-card-header">
      {(title || description) && (
        <div className="pstdio-widget-card-heading">
          {title && <h2>{title}</h2>}
          {description && <p className="pstdio-widget-card-description">{description}</p>}
        </div>
      )}
      {controls}
    </div>
  );
}

export function WidgetCard(props: WidgetCardProps) {
  const { widget, hidden, source, originalCustomSource, controls } = props;
  const tableKey = useId();

  const cardDescription = widget.kind === "metric" ? undefined : widget.description?.trim();
  const metricDescription = widget.description ?? source?.metric?.description;
  const activeCustomSourceId = widget.kind === "custom" ? widget.source : undefined;
  const customSourceIds = activeCustomSourceId === undefined ? [] : [activeCustomSourceId];
  // Keep the saved source mounted while the draft previews another source or type.
  if (originalCustomSource && originalCustomSource.id !== activeCustomSourceId) {
    customSourceIds.push(originalCustomSource.id);
  }
  return (
    <SimpleCard
      as="article"
      aria-label={widgetLabel(widget, source?.name)}
      style={{
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        borderRadius: "inherit",
      }}
      data-dashboard-widget-body=""
    >
      <WidgetHeading title={widget.title.trim()} description={cardDescription} controls={controls} />
      {widget.kind === "metric" && (
        <div
          style={{
            paddingInline: "var(--pstdio-space-xl)",
            paddingBottom: "var(--pstdio-space-xl)",
            flex: "1",
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
          }}
        >
          <div
            className="pstdio-row"
            style={{ alignItems: "center", justifyContent: "space-between", gap: "var(--pstdio-space-xl)" }}
          >
            <p className="pstdio-widget-metric-value">{source?.metric?.value ?? "—"}</p>
            {source && Boolean(source.series?.length) && (
              <div
                style={{ width: "calc(var(--ui-spacing) * 24)", height: "calc(var(--ui-spacing) * 12)", minWidth: 0 }}
              >
                <DashboardChart widget={widget} source={source} sparkline />
              </div>
            )}
          </div>
          {metricDescription && <p className="pstdio-widget-card-description">{metricDescription}</p>}
        </div>
      )}
      {(widget.kind === "line" || widget.kind === "bar") && (
        <div className="pstdio-widget-plot">
          {source?.series?.length ? (
            <DashboardChart widget={widget} source={source} />
          ) : (
            <p className="pstdio-widget-empty">No chart data</p>
          )}
        </div>
      )}
      {widget.kind === "scatter" && (
        <div className="pstdio-widget-plot">
          <DashboardScatterChart widget={widget} scatter={source?.scatter} />
        </div>
      )}
      {widget.kind === "ring" && (
        <div className="pstdio-widget-plot">
          <DashboardRingChart widget={widget} series={source?.series} />
        </div>
      )}
      {widget.kind === "table" && (
        <div className="pstdio-widget-plot">
          {source?.table ? (
            <DataTable
              {...source.table}
              isReadOnly
              selectionMode="none"
              fullWidth
              toolbarStorageKey={`dashboard-${tableKey}-${widget.source}`}
            />
          ) : (
            <p className="pstdio-widget-empty">No table data</p>
          )}
        </div>
      )}
      {customSourceIds.map((id) => {
        const selected = id === activeCustomSourceId;
        const active = selected && !hidden;
        return (
          <UiScopeActivity key={id} active={active}>
            <ScrollArea hidden={!active} className="pstdio-widget-scroll pstdio-widget-custom-content">
              <ScrollAreaViewport>
                <ScrollAreaContent>
                  {customContent(widget, selected ? source : originalCustomSource) ?? (
                    <p className="pstdio-widget-empty">No widget content</p>
                  )}
                </ScrollAreaContent>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar orientation="vertical">
                <ScrollAreaThumb />
              </ScrollAreaScrollbar>
            </ScrollArea>
          </UiScopeActivity>
        );
      })}
    </SimpleCard>
  );
}
