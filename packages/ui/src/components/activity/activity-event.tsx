import type { ComponentProps, ReactNode } from "react";
import type { ActivityActor } from "./activity.types";
import { ActivityAvatar } from "./activity-avatar";
import "./activity.css";

export interface ActivityEventProps extends Omit<ComponentProps<"li">, "title"> {
  actor?: ActivityActor;
  icon?: ReactNode;
  iconColor?: string;
  iconBackground?: string;
  timestamp?: ReactNode;
  children: ReactNode;
}

export const ActivityEvent = (props: ActivityEventProps) => {
  const {
    actor,
    icon,
    iconColor = "fg",
    iconBackground = "transparent",
    timestamp,
    children,
    className,
    ...rootProps
  } = props;

  return (
    <li {...rootProps} className={["pstdio-activity-event", className].filter(Boolean).join(" ")}>
      {icon || actor?.showAvatar !== false ? (
        <span className="pstdio-activity-event-connector">
          <ActivityAvatar actor={actor} icon={icon} color={iconColor} background={iconBackground} />
        </span>
      ) : null}
      <div className="pstdio-activity-event-title">
        {actor ? <span className="pstdio-activity-actor">{actor.name}</span> : null}
        <span className="pstdio-activity-event-content">{children}</span>
        {timestamp ? <span className="pstdio-activity-event-time">{timestamp}</span> : null}
      </div>
    </li>
  );
};
