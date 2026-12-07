import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  CircleStop,
  ClockAlert,
  LoaderCircle,
} from "lucide-react";
import type { CSSProperties, MouseEventHandler } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";

export const sessionCompletionStatuses = [
  "pending",
  "in_progress",
  "awaiting_input",
  "queued",
  "completed",
  "failed",
  "cancelled",
  "disconnected",
] as const;

export type SessionCompletionStatus = (typeof sessionCompletionStatuses)[number];

export const resolveSessionIndicatorIcon = (status: SessionCompletionStatus | undefined) => {
  if (status === "in_progress") return LoaderCircle;
  if (status === "completed") return CircleCheck;
  if (status === "failed") return CircleAlert;
  if (status === "cancelled") return CircleStop;
  if (status === "disconnected") return CirclePause;
  if (status === "queued") return ClockAlert;
  if (status === "awaiting_input") return CircleDot;
  return CircleDashed;
};

export const resolveSessionIndicatorColor = (status: SessionCompletionStatus | undefined) => {
  if (status === "in_progress") return "fg.info";
  if (status === "completed") return "fg.success";
  if (status === "failed") return "fg.error";
  if (status === "cancelled") return "fg.warning";
  if (status === "disconnected") return "fg.warning";
  if (status === "queued") return "fg.info";
  if (status === "awaiting_input") return "fg.warning";
  return "fg.muted";
};

interface SessionIndicatorProps {
  color?: string;
  status?: SessionCompletionStatus;
  boxSize?: CSSProperties["width"];
  ariaLabel?: string;
  cursor?: CSSProperties["cursor"];
  onClick?: MouseEventHandler<SVGSVGElement>;
}

export const SessionIndicator = (props: SessionIndicatorProps) => {
  const { status, boxSize = "14px", ariaLabel = "Session status", cursor, onClick, color } = props;

  const Indicator = resolveSessionIndicatorIcon(status);
  const size = boxSize === "icon-xs" ? "0.875rem" : boxSize;
  return (
    <Indicator
      role="img"
      aria-label={ariaLabel}
      style={{
        width: size,
        height: size,
        color: semanticUiColor(color ?? resolveSessionIndicatorColor(status)),
        cursor,
      }}
      onClick={onClick}
    />
  );
};
