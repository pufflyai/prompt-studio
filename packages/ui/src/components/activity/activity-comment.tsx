import { Children, type ComponentProps, type ReactNode } from "react";
import { LazyRichMessage } from "../rich-text/lazy-rich-message";
import type { ActivityActor } from "./activity.types";
import { ActivityAvatar } from "./activity-avatar";
import "./activity.css";

interface ActivityCommentHeaderProps {
  actor: ActivityActor;
  icon?: ReactNode;
  iconColor?: string;
  iconBackground?: string;
  timestamp?: ReactNode;
  actions?: ReactNode;
}

export interface ActivityCommentProps extends Omit<ComponentProps<"article">, "title">, ActivityCommentHeaderProps {
  tone?: "default" | "sent" | "attention";
  size?: "comfortable" | "compact";
  replies?: ReactNode;
  composer?: ReactNode;
  children: ReactNode;
}

export interface ActivityReplyProps extends Omit<ComponentProps<"div">, "title"> {
  actor: ActivityActor;
  timestamp?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

const ActivityCommentHeader = (props: ActivityCommentHeaderProps) => {
  const { actor, icon, iconColor, iconBackground, timestamp, actions } = props;
  return (
    <div className="pstdio-activity-comment-header">
      <ActivityAvatar actor={actor} icon={icon} color={iconColor} background={iconBackground} />
      <span className="pstdio-activity-comment-actor">{actor.name}</span>
      {timestamp ? <span className="pstdio-activity-comment-time">{timestamp}</span> : null}
      {actions ? <div className="pstdio-activity-comment-actions">{actions}</div> : null}
    </div>
  );
};

export const ActivityReply = ({ actor, timestamp, actions, children, className, ...props }: ActivityReplyProps) => (
  <div
    {...props}
    className={["pstdio-activity-reply", className].filter(Boolean).join(" ")}
    data-has-avatar={actor.showAvatar !== false || undefined}
  >
    <ActivityCommentHeader actor={actor} timestamp={timestamp} actions={actions} />
    <div className="pstdio-activity-comment-content">
      {typeof children === "string" ? <LazyRichMessage defaultState={children} fullWidth /> : children}
    </div>
  </div>
);

export const ActivityComment = (props: ActivityCommentProps) => {
  const {
    actor,
    icon,
    iconColor,
    iconBackground,
    timestamp,
    actions,
    tone,
    size,
    replies,
    composer,
    children,
    className,
    ...rest
  } = props;
  return (
    <article
      {...rest}
      className={["pstdio-activity-comment", className].filter(Boolean).join(" ")}
      data-tone={tone}
      data-size={size}
    >
      <div className="pstdio-activity-comment-body">
        <ActivityCommentHeader
          actor={actor}
          icon={icon}
          iconColor={iconColor}
          iconBackground={iconBackground}
          timestamp={timestamp}
          actions={actions}
        />
        <div className="pstdio-activity-comment-content">
          {typeof children === "string" ? <LazyRichMessage defaultState={children} fullWidth /> : children}
        </div>
      </div>
      {Children.count(replies) > 0 ? <div className="pstdio-activity-comment-section">{replies}</div> : null}
      {composer ? <div className="pstdio-activity-comment-section">{composer}</div> : null}
    </article>
  );
};
