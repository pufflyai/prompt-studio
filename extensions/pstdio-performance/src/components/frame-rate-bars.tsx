import "../performance.css";

// 50 fps or more stays quiet; slower seconds take the warning or error color.
export const frameRateColor = (fps: number | undefined) => {
  if (fps === undefined) return "var(--pstdio-fg-disabled)";
  if (fps >= 50) return "var(--ui-muted-foreground)";
  if (fps >= 30) return "var(--pstdio-fg-warning)";
  return "var(--pstdio-fg-error)";
};

const barColor = (fps: number | undefined) => {
  if (fps === undefined) return "var(--ui-border)";
  if (fps >= 50) return "var(--pstdio-fg-disabled)";
  return frameRateColor(fps);
};

interface FrameRateBarsProps {
  buckets: number[];
  count: number;
  compact?: boolean;
}

// One bar per second, newest on the right. Missing seconds draw as a flat line.
export const FrameRateBars = (props: FrameRateBarsProps) => {
  const { buckets, count, compact } = props;
  const recent = buckets.slice(-count);
  const bars = [...Array<number | undefined>(count - recent.length).fill(undefined), ...recent];
  return (
    <div className="performance-bars" data-compact={compact || undefined} aria-hidden>
      {bars.map((fps, index) => (
        <span
          // Bars are positional; a second has no identity of its own.
          key={index}
          className="performance-fps-bar"
          style={{ height: `${Math.max(8, (Math.min(fps ?? 0, 60) / 60) * 100)}%`, backgroundColor: barColor(fps) }}
        />
      ))}
    </div>
  );
};
