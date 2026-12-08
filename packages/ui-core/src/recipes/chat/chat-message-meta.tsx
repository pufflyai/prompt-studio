/** @jsxImportSource @emotion/react */
import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { useSyncExternalStore } from "react";

export interface ChatSender {
  type: "user" | "session";
  id: string;
  name: string;
}

export const hasVisibleSender = (sender?: ChatSender) =>
  Boolean(sender && (sender.type !== "user" || sender.id !== "local"));

export const MessageSender = ({
  sender,
  onOpenSession,
}: {
  sender?: ChatSender;
  onOpenSession?: (id: string) => void;
}) => {
  if (!sender || !hasVisibleSender(sender)) return null;
  const open = sender.type === "session" && onOpenSession;
  const initials = sender.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  const target = open ? (
    <Button
      type="button"
      className="pstdio-action-quiet"
      aria-label={`Open session ${sender.name}`}
      onClick={() => open(sender.id)}
    />
  ) : (
    <span role="img" aria-label={`Message from ${sender.name}`} />
  );

  return (
    <Tooltip type="description">
      <TooltipTrigger
        render={target}
        tabIndex={0}
        css={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          inlineSize: "var(--pstdio-control-height-xs)",
          blockSize: "var(--pstdio-control-height-xs)",
          minInlineSize: 0,
          padding: 0,
          border: 0,
          background: "transparent",
          boxShadow: "none",
          flexShrink: 0,
          borderRadius: "var(--pstdio-avatar-radius)",
        }}
      >
        <Avatar
          aria-hidden="true"
          css={{
            inlineSize: "1rem",
            blockSize: "1rem",
            color: "var(--ui-muted-foreground)",
            background: "var(--ui-muted)",
            fontSize: "0.5rem",
          }}
        >
          <AvatarFallback css={{ fontSize: "inherit" }}>{initials}</AvatarFallback>
        </Avatar>
      </TooltipTrigger>
      <TooltipContent>{sender.name}</TooltipContent>
    </Tooltip>
  );
};

const units = [
  ["yr", 365 * 86_400_000],
  ["mo", 30 * 86_400_000],
  ["day", 86_400_000],
  ["hr", 3_600_000],
  ["min", 60_000],
] as const;
const exact = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" });
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const update of listeners) update();
  }, 15_000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
};

export const validTimestamp = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(new Date(value).getTime());

const formatRelative = (time: number) => {
  const age = Math.max(0, Date.now() - time);
  const unit = units.find(([, duration]) => age >= duration);
  if (!unit) return "Just now";
  const [label, duration] = unit;
  const count = Math.floor(age / duration);
  return `${count} ${label === "day" && count > 1 ? "days" : label} ago`;
};

export const MessageTime = ({ time }: { time: number }) => {
  const readLabel = () => formatRelative(time);
  const label = useSyncExternalStore(subscribe, readLabel, readLabel);
  return (
    <Tooltip type="description">
      <TooltipTrigger
        render={<time dateTime={new Date(time).toISOString()} />}
        tabIndex={0}
        css={{
          display: "inline",
          height: "auto",
          padding: 0,
          border: 0,
          background: "transparent",
          boxShadow: "none",
          color: "inherit",
          font: "inherit",
          whiteSpace: "nowrap",
          cursor: "help",
          "&:focus-visible": { outline: "none", textDecoration: "underline" },
        }}
      >
        {label}
      </TooltipTrigger>
      <TooltipContent>{exact.format(time)}</TooltipContent>
    </Tooltip>
  );
};
