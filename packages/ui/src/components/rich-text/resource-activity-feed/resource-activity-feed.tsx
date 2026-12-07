import { Button } from "@ui-sdk/react/button";
import {
  Activity,
  Bell,
  CircleAlert,
  Component,
  ExternalLink,
  GitBranch,
  Info,
  LoaderCircle,
  MessageCircle,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import {
  type ActivityActor,
  ActivityComment,
  ActivityEvent,
  ActivityFeed,
  ActivityTimeline,
} from "@/components/activity";
import { AlertMessage } from "@/components/primitives/alert";
import { EmptyState } from "@/components/primitives/empty-state";
import { RichMessage } from "../rich-message/rich-message";
import "./resource-activity-feed.css";

export type ResourceActivityFeedSize = "comfortable" | "compact";

export type ResourceActivityIconName =
  | "activity"
  | "bell"
  | "circle-alert"
  | "component"
  | "external-link"
  | "git-branch"
  | "info"
  | "message-circle"
  | "scan-search"
  | "sparkles";

export interface ResourceActivityRelatedResource {
  id: string;
  type: string;
  label: string;
}

export interface ResourceActivityFeedAction {
  id: string;
  label: string;
  icon?: ResourceActivityIconName;
}

export interface ResourceActivityFeedAttention {
  statusLabel?: string;
  icon?: ResourceActivityIconName;
  actions?: readonly ResourceActivityFeedAction[];
}

interface ResourceActivityFeedItemBase {
  id: string;
  createdAt: string;
  timestampLabel?: string;
  actor?: ActivityActor;
  icon?: ResourceActivityIconName;
  relatedResources?: readonly ResourceActivityRelatedResource[];
}

export interface ResourceActivityFeedEventItem extends ResourceActivityFeedItemBase {
  kind: "event";
  summary: string;
}

export interface ResourceActivityFeedMessageItem extends ResourceActivityFeedItemBase {
  kind: "message";
  markdown: string;
  attention?: ResourceActivityFeedAttention;
}

export type ResourceActivityFeedItem = ResourceActivityFeedEventItem | ResourceActivityFeedMessageItem;

export interface ResourceActivityFeedProps extends Omit<ComponentProps<"div">, "children"> {
  items: readonly ResourceActivityFeedItem[];
  size?: ResourceActivityFeedSize;
  isLoading?: boolean;
  error?: string | null;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  errorTitle?: string;
  loadMoreLabel?: string;
  loadingLabel?: string;
  fallbackActorName?: string;
  formatTimestamp?: (createdAt: string, item: ResourceActivityFeedItem) => ReactNode;
  onActionSelect?: (action: ResourceActivityFeedAction, item: ResourceActivityFeedMessageItem) => void;
  onLoadMore?: () => void;
  onRelatedResourceSelect?: (resource: ResourceActivityRelatedResource, item: ResourceActivityFeedItem) => void;
}

interface ItemActionsProps {
  item: ResourceActivityFeedItem;
  size: ResourceActivityFeedSize;
  onActionSelect?: ResourceActivityFeedProps["onActionSelect"];
  onRelatedResourceSelect?: ResourceActivityFeedProps["onRelatedResourceSelect"];
}

interface ResourceActivityItemProps extends ItemActionsProps {
  fallbackActorName: string;
  formatTimestamp: NonNullable<ResourceActivityFeedProps["formatTimestamp"]>;
}

const iconComponents: Record<ResourceActivityIconName, typeof Activity> = {
  activity: Activity,
  bell: Bell,
  "circle-alert": CircleAlert,
  component: Component,
  "external-link": ExternalLink,
  "git-branch": GitBranch,
  info: Info,
  "message-circle": MessageCircle,
  "scan-search": ScanSearch,
  sparkles: Sparkles,
};

const ActivityIcon = (props: { name: ResourceActivityIconName }) => {
  const IconComponent = iconComponents[props.name];
  return <IconComponent size={13} aria-hidden />;
};

const ItemActions = (props: ItemActionsProps) => {
  const { item, onActionSelect, onRelatedResourceSelect } = props;
  const attentionActions = item.kind === "message" ? item.attention?.actions : undefined;
  if (!item.relatedResources?.length && !attentionActions?.length) return null;

  return (
    <span className="pstdio-resource-activity-actions">
      {attentionActions?.map((action) => (
        <Button
          key={action.id}
          type="button"
          data-size="xs"
          data-variant="outline"
          disabled={!onActionSelect}
          onClick={() => onActionSelect?.(action, item as ResourceActivityFeedMessageItem)}
        >
          {action.icon ? <ActivityIcon name={action.icon} /> : null}
          {action.label}
        </Button>
      ))}
      {item.relatedResources?.map((resource) => (
        <Button
          key={`${resource.type}:${resource.id}`}
          type="button"
          data-size="xs"
          data-variant="ghost"
          disabled={!onRelatedResourceSelect}
          onClick={() => onRelatedResourceSelect?.(resource, item)}
        >
          {resource.label}
        </Button>
      ))}
    </span>
  );
};

const AttentionStatus = (props: { attention: ResourceActivityFeedAttention }) => {
  const { attention } = props;
  if (!attention.statusLabel) return null;

  return (
    <span className="pstdio-resource-activity-status">
      <ActivityIcon name={attention.icon ?? "bell"} />
      {attention.statusLabel}
    </span>
  );
};

const ResourceActivityItem = (props: ResourceActivityItemProps) => {
  const { item, size, fallbackActorName, formatTimestamp, onActionSelect, onRelatedResourceSelect } = props;
  const actor = item.actor ?? { name: fallbackActorName };
  const timestamp = (
    <time dateTime={item.createdAt}>{item.timestampLabel ?? formatTimestamp(item.createdAt, item)}</time>
  );

  if (item.kind === "event") {
    return (
      <ActivityTimeline>
        <ActivityEvent
          actor={actor}
          icon={item.icon ? <ActivityIcon name={item.icon} /> : undefined}
          timestamp={timestamp}
          style={size === "compact" ? { paddingInline: "var(--pstdio-space-sm)" } : undefined}
        >
          <span>{item.summary}</span>
          <ItemActions item={item} size={size} onRelatedResourceSelect={onRelatedResourceSelect} />
        </ActivityEvent>
      </ActivityTimeline>
    );
  }

  const attentionIcon = item.attention?.icon ?? "bell";

  return (
    <ActivityComment
      actor={actor}
      icon={item.attention ? <ActivityIcon name={attentionIcon} /> : undefined}
      iconColor={item.attention ? "fg.warning" : undefined}
      iconBackground={item.attention ? "bg.warning" : undefined}
      timestamp={timestamp}
      actions={item.attention ? <AttentionStatus attention={item.attention} /> : undefined}
      tone={item.attention ? "attention" : "default"}
      size={size}
    >
      <div className="pstdio-resource-activity-message" data-size={size}>
        <RichMessage defaultState={item.markdown} fullWidth />
        <ItemActions
          item={item}
          size={size}
          onActionSelect={onActionSelect}
          onRelatedResourceSelect={onRelatedResourceSelect}
        />
      </div>
    </ActivityComment>
  );
};

const defaultFormatTimestamp = (createdAt: string) => createdAt;

export const ResourceActivityFeed = (props: ResourceActivityFeedProps) => {
  const {
    items,
    size = "comfortable",
    isLoading = false,
    error,
    hasMore = false,
    isLoadingMore = false,
    emptyTitle = "No activity yet",
    emptyDescription = "Events and messages will appear here.",
    errorTitle = "Activity unavailable",
    loadMoreLabel = "Load more",
    loadingLabel = "Loading activity",
    fallbackActorName = "System",
    formatTimestamp = defaultFormatTimestamp,
    onActionSelect,
    onLoadMore,
    onRelatedResourceSelect,
    style,
    className,
    ...rootProps
  } = props;

  if (error) {
    return (
      <div {...rootProps} style={style} className={className}>
        <AlertMessage status="error" title={errorTitle} size="sm">
          {error}
        </AlertMessage>
      </div>
    );
  }

  if (isLoading && items.length === 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        {...rootProps}
        style={style}
        className={["pstdio-resource-activity-loading", className].filter(Boolean).join(" ")}
      >
        <LoaderCircle size={16} aria-hidden />
        <span>{loadingLabel}</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div {...rootProps} style={style} className={className}>
        <EmptyState title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  return (
    <ActivityFeed
      {...rootProps}
      className={className}
      style={{ gap: `var(--pstdio-space-${size === "compact" ? "sm" : "md"})`, ...style }}
    >
      {items.map((item) => (
        <ResourceActivityItem
          key={item.id}
          item={item}
          size={size}
          fallbackActorName={fallbackActorName}
          formatTimestamp={formatTimestamp}
          onActionSelect={onActionSelect}
          onRelatedResourceSelect={onRelatedResourceSelect}
        />
      ))}
      {hasMore ? (
        <Button
          type="button"
          style={{ width: "100%" }}
          data-size={size === "compact" ? "xs" : "sm"}
          data-variant="ghost"
          aria-busy={isLoadingMore || undefined}
          disabled={isLoadingMore}
          onClick={onLoadMore}
        >
          {loadMoreLabel}
        </Button>
      ) : null}
    </ActivityFeed>
  );
};
