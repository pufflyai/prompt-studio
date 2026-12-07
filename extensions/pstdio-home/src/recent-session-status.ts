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

const statusIcons = {
  pending: CircleDashed,
  in_progress: LoaderCircle,
  awaiting_input: CircleDot,
  queued: ClockAlert,
  completed: CircleCheck,
  failed: CircleAlert,
  cancelled: CircleStop,
  disconnected: CirclePause,
};

export type RecentSessionStatus = keyof typeof statusIcons;

export const isRecentSessionStatus = (value: unknown): value is RecentSessionStatus =>
  typeof value === "string" && Object.hasOwn(statusIcons, value);

export const resolveRecentSessionIcon = (status: RecentSessionStatus | undefined) =>
  status ? statusIcons[status] : CircleDashed;
