import type { ComponentProps, ReactNode } from "react";
import "./activity.css";

export interface ActivityRootProps extends ComponentProps<"div"> {
  children: ReactNode;
}

export interface ActivityHeaderProps extends Omit<ComponentProps<"div">, "title"> {
  title?: ReactNode;
  actions?: ReactNode;
}

export interface ActivityFeedProps extends ComponentProps<"div"> {
  children: ReactNode;
}

export const ActivityRoot = ({ className, ...props }: ActivityRootProps) => (
  <div {...props} className={["pstdio-activity-stack", className].filter(Boolean).join(" ")} />
);

export const ActivityHeader = ({ title = "Activity", actions, className, ...props }: ActivityHeaderProps) => (
  <div {...props} className={["pstdio-activity-header", className].filter(Boolean).join(" ")}>
    <span>{title}</span>
    {actions ? <div className="pstdio-activity-header-actions">{actions}</div> : null}
  </div>
);

export const ActivityFeed = ({ className, ...props }: ActivityFeedProps) => (
  <div {...props} className={["pstdio-activity-stack", className].filter(Boolean).join(" ")} />
);
