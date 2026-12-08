/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { X } from "lucide-react";
import { useState } from "react";
import { Alert, EmptyState } from "./feedback";
import { IconButton } from "./icon-button";
import { Badge, muted, row, stack } from "./layout";
import { ListRowButton } from "./list-row-button";
import { SearchField } from "./search-field";

export interface NotificationInboxAction {
  id: string;
  label: string;
  destructive?: boolean;
}

export interface NotificationInboxItem {
  id: string;
  title: string;
  description?: string;
  context?: string;
  time?: string;
  unread?: boolean;
  priority?: string;
  actions?: readonly NotificationInboxAction[];
}

export interface NotificationInboxGroup {
  id: string;
  label: string;
  items: readonly NotificationInboxItem[];
}

export interface NotificationInboxProps {
  groups: readonly NotificationInboxGroup[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onOpen?: (item: NotificationInboxItem) => void;
  onAction?: (item: NotificationInboxItem, action: NotificationInboxAction) => void;
  onDismiss?: (item: NotificationInboxItem) => void;
}

const matches = (item: NotificationInboxItem, search: string) =>
  [item.title, item.description, item.context, item.priority, ...(item.actions?.map(({ label }) => label) ?? [])].some(
    (value) => value?.toLocaleLowerCase().includes(search),
  );

const NotificationRow = ({
  item,
  onOpen,
  onAction,
  onDismiss,
}: Pick<NotificationInboxProps, "onOpen" | "onAction" | "onDismiss"> & { item: NotificationInboxItem }) => {
  const details = (
    <span css={[stack, { minInlineSize: 0, overflowWrap: "anywhere", textAlign: "start" }]}>
      <strong>{item.title}</strong>
      {item.description && <span>{item.description}</span>}
      {(item.context || item.time) && <span css={muted}>{[item.context, item.time].filter(Boolean).join(" · ")}</span>}
    </span>
  );
  return (
    <li
      css={[
        row,
        {
          minInlineSize: 0,
          flexWrap: "wrap",
          alignItems: "start",
          borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
        },
      ]}
    >
      {onOpen ? (
        <ListRowButton css={{ flex: "1 1 var(--pstdio-board-column-width)" }} onClick={() => onOpen(item)}>
          {details}
        </ListRowButton>
      ) : (
        <div css={{ flex: "1 1 var(--pstdio-board-column-width)", padding: "var(--pstdio-space-md)" }}>{details}</div>
      )}
      <div css={[row, { flexWrap: "wrap", padding: "var(--pstdio-space-xs)" }]}>
        {item.priority && <Badge tone="outline">{item.priority}</Badge>}
        {item.unread && <Badge tone="outline">New</Badge>}
        {item.actions?.map(
          (action) =>
            onAction && (
              <Button
                type="button"
                key={action.id}
                data-size="xs"
                data-variant={action.destructive ? "destructive" : "outline"}
                onClick={() => onAction(item, action)}
              >
                {action.label}
              </Button>
            ),
        )}
        {onDismiss && (
          <IconButton
            data-size="xs"
            className="pstdio-action-quiet"
            aria-label={`Dismiss ${item.title}`}
            onClick={(event) => {
              const listItem = event.currentTarget.closest("li");
              const next = listItem?.nextElementSibling ?? listItem?.previousElementSibling;
              const search = listItem?.closest("section")?.querySelector("input");
              (next?.querySelector("button") ?? search)?.focus();
              onDismiss(item);
            }}
          >
            <X aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </li>
  );
};

export const NotificationInbox = ({
  groups,
  loading,
  error,
  onRetry,
  onOpen,
  onAction,
  onDismiss,
}: NotificationInboxProps) => {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const visible = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => matches(item, search)) }))
    .filter((group) => group.items.length > 0);
  return (
    <section aria-label="Notification inbox" css={stack}>
      <SearchField label="Search notifications" value={query} onChange={setQuery} />
      {error && (
        <Alert role="alert" tone="error" end={onRetry && <Button onClick={onRetry}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {loading && <div role="status">Loading notifications…</div>}
      {!loading && !error && !visible.length && (
        <EmptyState>{search ? "No matching notifications" : "No pending notifications"}</EmptyState>
      )}
      {visible.length > 0 && (
        <ScrollArea>
          <ScrollAreaViewport css={{ maxBlockSize: "var(--pstdio-list-max-height)" }}>
            <ScrollAreaContent>
              {visible.map((group) => (
                <div key={group.id}>
                  <h3 css={[row, { margin: 0 }]}>
                    {group.label} <Badge tone="outline">{group.items.length}</Badge>
                  </h3>
                  <ul aria-label={group.label} css={{ padding: 0, margin: 0, listStyle: "none" }}>
                    {group.items.map((item) => (
                      <NotificationRow
                        key={item.id}
                        item={item}
                        onOpen={onOpen}
                        onAction={onAction}
                        onDismiss={onDismiss}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      )}
    </section>
  );
};
