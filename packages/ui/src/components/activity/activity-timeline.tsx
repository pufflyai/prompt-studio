import type { ComponentProps, ReactNode } from "react";
import "./activity.css";

export interface ActivityTimelineProps extends ComponentProps<"ol"> {
  children: ReactNode;
}

export const ActivityTimeline = ({ className, ...props }: ActivityTimelineProps) => (
  <ol {...props} className={["pstdio-activity-timeline", className].filter(Boolean).join(" ")} />
);
