/** @jsxImportSource @emotion/react */
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

const units = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
] as const;
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const exact = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "long" });

export const ActivityTime = ({ time, now }: { time: number; now: number }) => {
  const age = Math.max(0, now - time);
  const unit = units.find(([, duration]) => age >= duration);
  return (
    <Tooltip>
      <TooltipTrigger
        render={<time dateTime={new Date(time).toISOString()} />}
        tabIndex={0}
        css={{
          display: "inline",
          height: "auto",
          padding: 0,
          border: 0,
          background: "transparent",
          color: "var(--ui-muted-foreground)",
          fontSize: "var(--pstdio-font-label)",
          fontWeight: "var(--pstdio-font-normal)",
          whiteSpace: "nowrap",
          cursor: "help",
          "&:focus-visible": { outline: "none", textDecoration: "underline" },
        }}
      >
        {unit ? relative.format(-Math.floor(age / unit[1]), unit[0]) : relative.format(0, "second")}
      </TooltipTrigger>
      <TooltipContent>{exact.format(time)}</TooltipContent>
    </Tooltip>
  );
};
