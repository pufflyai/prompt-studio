import type { CollectionPageStatistic } from "@pstdio/sdk/extensions";
import type { Header, HeaderGroup } from "@tanstack/react-table";
import { DataTableStatChart } from "./data-table-stat-chart";
import { buildHistogramStat, buildTopValuesStat, countUniqueStatValues } from "./data-table-stats";
import type { DataTableColumnRenderer, DataTableColumnStat, RowData } from "./types";

const formatNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format;
const STAT_CHART_COLOR = "vis.categorical.1";

interface SingleValueStatProps {
  value: string;
  count: number;
}

const SingleValueStat = (props: SingleValueStatProps) => {
  const { value, count } = props;

  return (
    <div
      className="pstdio-flex"
      data-single-value-stat
      style={{ flexDirection: "column", gap: "var(--pstdio-space-xs)", alignItems: "flex-start", minWidth: 0 }}
    >
      <span className="pstdio-data-table-stat-value">{value}</span>
      <span className="pstdio-data-table-stat-caption">
        {formatNumber(count)} {count === 1 ? "value" : "values"}
      </span>
    </div>
  );
};

interface UniqueStatProps {
  renderer?: DataTableColumnRenderer;
  summary?: Extract<CollectionPageStatistic, { type: "unique" }>;
  rows: RowData[];
  columnId: string;
}

const UniqueStat = (props: UniqueStatProps) => {
  const { rows, columnId } = props;
  const count = props.summary?.count ?? countUniqueStatValues(rows, columnId, props.renderer);

  return (
    <div
      className="pstdio-flex"
      style={{ flexDirection: "column", gap: "var(--pstdio-space-xs)", alignItems: "flex-start" }}
    >
      <span className="pstdio-data-table-stat-value">{formatNumber(count)}</span>
      <span className="pstdio-data-table-stat-caption">unique values</span>
    </div>
  );
};

interface HistogramStatProps {
  renderer?: DataTableColumnRenderer;
  summary?: Extract<CollectionPageStatistic, { type: "histogram" }>;
  rows: RowData[];
  columnId: string;
  binCount: number;
}

const HistogramStat = (props: HistogramStatProps) => {
  const { rows, columnId, binCount } = props;
  const histogram = props.summary
    ? props.summary.histogram
    : buildHistogramStat(rows, columnId, binCount, props.renderer);

  if (!histogram) {
    return <span className="pstdio-data-table-stat-caption">No numeric values</span>;
  }

  const valueCount = histogram.bins.reduce((total, bin) => total + bin.count, 0);
  if (histogram.min === histogram.max) {
    return <SingleValueStat value={formatNumber(histogram.min)} count={valueCount} />;
  }

  return (
    <div className="pstdio-flex" style={{ flexDirection: "column", width: "100%", gap: "var(--pstdio-space-xs)" }}>
      <DataTableStatChart
        data={histogram.bins}
        dataKey="count"
        color={STAT_CHART_COLOR}
        height="40px"
        ariaLabel={`Distribution for ${columnId}`}
        tooltipLabel={(bin) => `${formatNumber(bin.start)} – ${formatNumber(bin.end)}`}
        tooltipValue={(value) => `${formatNumber(Number(value))} values`}
        tooltipSeriesLabel="Count"
      />
      <div className="pstdio-flex" style={{ justifyContent: "space-between", gap: "var(--pstdio-space-md)" }}>
        <span className="pstdio-data-table-stat-caption">{formatNumber(histogram.min)}</span>
        <span className="pstdio-data-table-stat-caption">{formatNumber(histogram.max)}</span>
      </div>
    </div>
  );
};

interface TopValuesStatProps {
  renderer?: DataTableColumnRenderer;
  summary?: Extract<CollectionPageStatistic, { type: "top-values" }>;
  rows: RowData[];
  columnId: string;
  limit: number;
}

const TopValuesStat = (props: TopValuesStatProps) => {
  const { rows, columnId, limit } = props;
  const groups = props.summary?.values ?? buildTopValuesStat(rows, columnId, limit, props.renderer);

  if (groups.length === 1 && groups[0]) {
    return <SingleValueStat value={groups[0].label} count={groups[0].count} />;
  }

  return (
    <div className="pstdio-flex" style={{ flexDirection: "column", width: "100%", gap: "var(--pstdio-space-xs)" }}>
      {groups.map((group) => (
        <div key={group.label} style={{ position: "relative", height: "18px" }}>
          <DataTableStatChart
            data={[group]}
            dataKey="percentage"
            categoryKey="label"
            color={STAT_CHART_COLOR}
            height="18px"
            ariaLabel={`${group.label}: ${group.percentage}%`}
            layout="vertical"
            domain={[0, 100]}
            barSize={18}
            tooltipLabel={(datum) => `${datum.label} · ${formatNumber(datum.count)} values`}
            tooltipValue={(value) => `${formatNumber(Number(value))}%`}
            tooltipSeriesLabel="Share"
          />
          <div
            className="pstdio-flex"
            style={{
              position: "absolute",
              inset: 0,
              paddingInline: "var(--pstdio-space-xs)",
              justifyContent: "space-between",
              gap: "var(--pstdio-space-md)",
              pointerEvents: "none",
            }}
          >
            <span className="pstdio-data-table-stat-segment">{group.label}</span>
            <span className="pstdio-data-table-stat-share">{group.percentage}%</span>
          </div>
        </div>
      ))}
    </div>
  );
};

interface DataTableStatProps {
  renderer?: DataTableColumnRenderer;
  summary?: CollectionPageStatistic;
  rows: RowData[];
  columnId: string;
  stat: DataTableColumnStat;
}

const DataTableStat = (props: DataTableStatProps) => {
  const { rows, columnId, stat } = props;

  if (stat.type === "unique")
    return (
      <UniqueStat
        renderer={props.renderer}
        rows={rows}
        columnId={columnId}
        summary={props.summary?.type === "unique" ? props.summary : undefined}
      />
    );
  if (stat.type === "histogram") {
    return (
      <HistogramStat
        renderer={props.renderer}
        rows={rows}
        columnId={columnId}
        binCount={stat.bins ?? 10}
        summary={props.summary?.type === "histogram" ? props.summary : undefined}
      />
    );
  }
  return (
    <TopValuesStat
      renderer={props.renderer}
      rows={rows}
      columnId={columnId}
      limit={stat.limit ?? 2}
      summary={props.summary?.type === "top-values" ? props.summary : undefined}
    />
  );
};

interface DataTableStatCellProps {
  columnRenderers?: Partial<Record<string, DataTableColumnRenderer>>;
  summaries?: Record<string, CollectionPageStatistic>;
  header: Header<RowData, unknown>;
  rows: RowData[];
  columnStats: Partial<Record<string, DataTableColumnStat>>;
}

const DataTableStatCell = (props: DataTableStatCellProps) => {
  const { header, rows, columnStats } = props;
  const stat = columnStats[header.column.id];

  return (
    <th data-column-id={header.column.id} data-stat-type={stat?.type} className="pstdio-data-table-stat-cell">
      {stat ? (
        <DataTableStat
          renderer={props.columnRenderers?.[header.column.id]}
          rows={rows}
          columnId={header.column.id}
          stat={stat}
          summary={props.summaries?.[header.column.id]}
        />
      ) : null}
    </th>
  );
};

interface DataTableStatsRowProps {
  columnRenderers?: Partial<Record<string, DataTableColumnRenderer>>;
  summaries?: Record<string, CollectionPageStatistic>;
  headerGroup: HeaderGroup<RowData>;
  rows: RowData[];
  columnStats: Partial<Record<string, DataTableColumnStat>>;
}

export const DataTableStatsRow = (props: DataTableStatsRowProps) => {
  const { headerGroup, rows, columnStats } = props;
  const hasVisibleStats = headerGroup.headers.some((header) => columnStats[header.column.id]);

  if (!hasVisibleStats) return null;

  return (
    <tr className="data-table-stats-row">
      {headerGroup.headers.map((header) => (
        <DataTableStatCell
          key={header.id}
          header={header}
          rows={rows}
          columnStats={columnStats}
          columnRenderers={props.columnRenderers}
          summaries={props.summaries}
        />
      ))}
    </tr>
  );
};
