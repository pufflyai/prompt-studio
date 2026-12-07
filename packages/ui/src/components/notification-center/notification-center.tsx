import { Skeleton, StatusLabel } from "@pstdio/ui-core/components";
import { Button } from "@ui-sdk/react/button";
import { Bell, Search, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { SearchModalContent } from "@/components/overlays/search-modal-content";
import { AlertMessage } from "@/components/primitives/alert";
import { ListRow } from "../list-row/list-row";
import type { ListRowAction } from "../list-row/list-row.types";
import type {
  NotificationCenterAction,
  NotificationCenterItem,
  NotificationCenterProps,
} from "./notification-center.types";
import "./notification-center.css";

const priorityLabels = {
  urgent: { label: "Urgent", tone: "danger", color: "fg.error" },
  high: { label: "High", tone: "review", color: "fg.warning" },
  normal: { label: "Normal", tone: "info", color: "fg.info" },
  low: { label: "Low", tone: "neutral", color: "fg.muted" },
} as const;

const itemSearchText = (item: NotificationCenterItem) =>
  [
    item.title,
    item.body,
    item.kind,
    item.priority,
    item.status,
    item.sourceLabel,
    item.targetLabel,
    item.searchText,
    ...(item.actions ?? []).map((action) => action.label),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

const filterItems = (items: NotificationCenterItem[], query: string) => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return items;
  return items.filter((item) => itemSearchText(item).includes(normalizedQuery));
};

const groupItems = (items: NotificationCenterItem[]) => {
  const needsInput = items.filter((item) => item.kind === "blocked");
  const urgent = items.filter(
    (item) => item.kind !== "blocked" && (item.priority === "urgent" || item.priority === "high"),
  );
  const normal = items.filter(
    (item) => item.kind !== "blocked" && (item.priority === "normal" || item.priority === "low"),
  );
  return [
    { id: "needs-input", label: "Needs input", items: needsInput },
    { id: "attention", label: "Needs attention", items: urgent },
    { id: "other", label: "Other", items: normal },
  ].filter((group) => group.items.length > 0);
};

const orderItemsForDisplay = (items: NotificationCenterItem[]) => groupItems(items).flatMap((group) => group.items);

const metadataDescription = (item: NotificationCenterItem) => {
  const parts = [item.body, item.targetLabel, item.sourceLabel, item.timeLabel].filter(Boolean);
  return parts.join(" · ");
};

const getActionButtons = (item: NotificationCenterItem, props: Pick<NotificationCenterProps, "onDismiss">) => {
  const actions: ListRowAction[] = [];

  if (props.onDismiss) {
    actions.push({
      id: "dismiss",
      label: "Dismiss",
      icon: <X size={14} />,
      tooltip: "Dismiss",
      onAction: () => props.onDismiss?.(item),
    });
  }

  return actions;
};

const NotificationEndContent = (props: {
  actions: NotificationCenterAction[];
  item: NotificationCenterItem;
  onRunAction?: NotificationCenterProps["onRunAction"];
}) => {
  const { actions, item, onRunAction } = props;
  return (
    <div
      className="pstdio-row"
      style={{ gap: "calc(var(--ui-spacing) * 2)", minWidth: 0, flexWrap: "wrap", justifyContent: "flex-end" }}
    >
      {item.priority !== "normal" ? (
        <StatusLabel label={priorityLabels[item.priority].label} tone={priorityLabels[item.priority].tone} />
      ) : null}
      {item.status === "open" ? <StatusLabel label="New" tone="info" /> : null}
      {actions.map((action) => (
        <Button
          key={action.id}
          type="button"
          data-size="xs"
          data-variant="outline"
          className="pstdio-notification-action"
          data-destructive={action.destructive || undefined}
          onClick={(event) => {
            event.stopPropagation();
            onRunAction?.(item, action);
          }}
        >
          <span>{action.label}</span>
        </Button>
      ))}
    </div>
  );
};

const NotificationRows = (
  props: {
    activeIndex: number;
    items: NotificationCenterItem[];
    onActiveIndexChange: (index: number) => void;
  } & Pick<NotificationCenterProps, "onActivateItem" | "onDismiss" | "onRunAction">,
) => {
  const { activeIndex, items, onActivateItem, onActiveIndexChange, onRunAction } = props;
  const groups = groupItems(items);
  let rowIndex = 0;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", paddingBlock: "var(--pstdio-space-md)" }}>
      {groups.map((group) => (
        <div className="pstdio-stack" key={group.id} style={{ gap: "var(--pstdio-space-xs)" }}>
          <p className="pstdio-notification-group-label">{group.label}</p>
          {group.items.map((item) => {
            const currentIndex = rowIndex;
            rowIndex += 1;
            return (
              <ListRow
                key={item.id}
                id={item.id}
                label={item.title}
                description={metadataDescription(item)}
                icon={<Bell size={14} />}
                iconColor={priorityLabels[item.priority].color}
                variant="compact"
                isSelected={currentIndex === activeIndex}
                endContent={
                  <NotificationEndContent item={item} actions={item.actions ?? []} onRunAction={onRunAction} />
                }
                actions={getActionButtons(item, props)}
                tabIndex={-1}
                onActivate={() => onActivateItem?.(item)}
                onPointerMove={() => onActiveIndexChange(currentIndex)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};

const LoadingRows = () => (
  <div className="pstdio-stack" style={{ gap: "calc(var(--ui-spacing) * 2)", padding: "var(--pstdio-space-lg)" }}>
    {[0, 1, 2, 3].map((row) => (
      <div className="pstdio-stack" key={row} style={{ gap: "var(--pstdio-space-xs)" }}>
        <Skeleton style={{ height: "1rem", width: row % 2 === 0 ? "68%" : "52%" }} />
        <Skeleton style={{ height: "0.75rem", width: "88%" }} />
      </div>
    ))}
  </div>
);

export const NotificationCenter = (props: NotificationCenterProps) => {
  const {
    autoFocus = false,
    emptyLabel = "No notifications.",
    error,
    footerEnd,
    bodyBefore,
    footerStart,
    items,
    loading = false,
    onActivateItem,
    onEscape,
    onQueryChange,
    query,
  } = props;
  const [internalQuery, setInternalQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeQuery = query ?? internalQuery;
  const filteredItems = filterItems(items, activeQuery);
  const displayItems = orderItemsForDisplay(filteredItems);
  const activeItem = displayItems[activeIndex] ?? null;

  useEffect(() => {
    if (!autoFocus) return;
    const timeout = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timeout);
  }, [autoFocus]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(displayItems.length - 1, 0)));
  }, [displayItems.length]);

  const updateQuery = (nextQuery: string) => {
    if (query === undefined) setInternalQuery(nextQuery);
    onQueryChange?.(nextQuery);
    setActiveIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, Math.max(displayItems.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem) onActivateItem?.(activeItem);
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (activeQuery.length > 0) {
      updateQuery("");
      return;
    }
    onEscape?.();
  };

  return (
    <SearchModalContent
      searchValue={activeQuery}
      searchPlaceholder="Search notifications"
      searchIcon={<Search size={14} />}
      searchInputRef={inputRef}
      searchAutoFocus={autoFocus}
      bodyBefore={bodyBefore}
      footerStart={footerStart}
      footerEnd={footerEnd}
      scrollAreaProps={{ style: { maxHeight: "24rem" }, showHorizontalScrollbar: false }}
      onSearchChange={updateQuery}
      onSearchKeyDown={handleKeyDown}
    >
      {error ? (
        <div style={{ padding: "var(--pstdio-space-lg)" }}>
          <AlertMessage status="error" title="Notifications unavailable" size="sm">
            {error}
          </AlertMessage>
        </div>
      ) : null}
      {!error && loading && <LoadingRows />}
      {!error && !loading && filteredItems.length === 0 && <p className="pstdio-notification-empty">{emptyLabel}</p>}
      {!error && !loading && filteredItems.length > 0 && (
        <NotificationRows
          {...props}
          items={filteredItems}
          activeIndex={activeIndex}
          onActiveIndexChange={setActiveIndex}
        />
      )}
    </SearchModalContent>
  );
};
