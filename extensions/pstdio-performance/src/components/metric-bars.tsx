import "../performance.css";

export interface MetricBar {
  value: number | null;
  // A timeout or restart takes a full-height bar in its own color.
  flag?: "warning" | "error";
}

interface MetricBarsProps {
  // One series per process, drawn side by side in each column.
  series: MetricBar[][];
  colors: string[];
  count: number;
  compact?: boolean;
}

const flagColor = { warning: "var(--pstdio-fg-warning)", error: "var(--pstdio-fg-error)" } as const;

// Columns share the frame-rate bars' clock: newest on the right, missing readings as a flat line.
export const MetricBars = (props: MetricBarsProps) => {
  const { series, colors, count, compact } = props;
  const max = Math.max(1, ...series.flat().map((bar) => bar.value ?? 0));
  const padded = series.map((bars) => {
    const recent = bars.slice(-count);
    return [...Array<MetricBar | undefined>(count - recent.length).fill(undefined), ...recent];
  });
  return (
    <div className="performance-bars" data-compact={compact || undefined} aria-hidden>
      {Array.from({ length: count }, (_, column) => (
        // Columns are positional; a sample has no identity of its own here.
        <div key={column} style={{ display: "flex", flex: "1", height: "100%", gap: "1px", alignItems: "end" }}>
          {padded.map((bars, index) => {
            const bar = bars[column];
            let color = bar?.value === null || !bar ? "var(--ui-border)" : colors[index];
            if (bar?.flag) color = flagColor[bar.flag];
            let size = 8;
            if (bar?.flag) size = 100;
            else if (bar?.value != null) size = Math.max(8, (bar.value / max) * 100);
            return (
              // Series are positional too: the first is always the backend.
              <span
                key={index}
                className="performance-metric-bar"
                style={{ height: `${size}%`, backgroundColor: color }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};
