/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Archive, Ellipsis, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Alert, EmptyState } from "./feedback";
import { IconButton, IconButtonTooltip } from "./icon-button";
import { muted, row, stack } from "./layout";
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
  onUnreadChange?: (item: NotificationInboxItem, unread: boolean) => void;
  onDismiss?: (item: NotificationInboxItem) => void;
}

const matches = (item: NotificationInboxItem, search: string) =>
  [item.title, item.description, item.context, item.priority, ...(item.actions?.map(({ label }) => label) ?? [])].some(
    (value) => value?.toLocaleLowerCase().includes(search),
  );

type RowActions = Pick<NotificationInboxProps, "onOpen" | "onAction" | "onUnreadChange" | "onDismiss">;

const NotificationRow = ({
  item,
  onOpen,
  onAction,
  onUnreadChange,
  onDismiss,
}: RowActions & { item: NotificationInboxItem }) => {
  const metadata = [item.context, item.time, item.priority].filter(Boolean).join(" · ");
  const hasActions = (onAction && item.actions?.length) || onUnreadChange || onDismiss;
  const details = (
    <span
      css={[stack, { gap: "var(--pstdio-space-2xs)", minInlineSize: 0, overflowWrap: "anywhere", textAlign: "start" }]}
    >
      <span css={{ fontWeight: item.unread ? "var(--pstdio-font-medium)" : "var(--pstdio-font-normal)" }}>
        {item.title}
      </span>
      {item.description && <span css={muted}>{item.description}</span>}
      {metadata && <span css={muted}>{metadata}</span>}
    </span>
  );
  return (
    <li
      data-inbox-row
      css={{
        display: "grid",
        gridTemplateColumns: "auto minmax(0, 1fr) auto",
        alignItems: "start",
        borderRadius: "var(--ui-radius)",
        "&:hover, &:focus-within": { background: "var(--pstdio-surface-hover)" },
      }}
    >
      <span
        aria-hidden="true"
        css={{
          inlineSize: "var(--pstdio-space-xs)",
          blockSize: "var(--pstdio-space-xs)",
          borderRadius: "50%",
          marginBlockStart: "var(--pstdio-space-md)",
          marginInlineStart: "var(--pstdio-space-sm)",
          background: item.unread ? "var(--pstdio-fg-info)" : "transparent",
        }}
      />
      {onOpen ? (
        <ListRowButton
          data-notification-focus=""
          aria-label={[item.title, item.priority, item.unread ? "unread" : undefined].filter(Boolean).join(", ")}
          css={{ padding: "var(--pstdio-space-xs) var(--pstdio-space-sm)", "&:hover": { background: "transparent" } }}
          onClick={() => {
            if (item.unread) onUnreadChange?.(item, false);
            onOpen(item);
          }}
        >
          {details}
        </ListRowButton>
      ) : (
        <div css={{ padding: "var(--pstdio-space-xs) var(--pstdio-space-sm)" }}>
          {item.unread && <span data-slot="visually-hidden">Unread</span>}
          {details}
        </div>
      )}
      {hasActions && (
        <Menu>
          <IconButtonTooltip label={`Actions for ${item.title}`}>
            <MenuTrigger
              data-notification-focus={onOpen ? undefined : ""}
              className="pstdio-action-quiet"
              data-size="xs"
            >
              <Ellipsis aria-hidden="true" />
            </MenuTrigger>
          </IconButtonTooltip>
          <MenuContent>
            {onAction &&
              item.actions?.map((action) => (
                <MenuItem
                  key={action.id}
                  value={`action:${action.id}`}
                  data-destructive={action.destructive || undefined}
                  onSelect={() => onAction(item, action)}
                >
                  {action.label}
                </MenuItem>
              ))}
            {onUnreadChange && (
              <MenuItem value="read" onSelect={() => onUnreadChange(item, !item.unread)}>
                {item.unread ? "Mark as read" : "Mark as unread"}
              </MenuItem>
            )}
            {onDismiss && (
              <MenuItem value="archive" onSelect={() => onDismiss(item)}>
                <Archive aria-hidden="true" />
                Archive
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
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
  onUnreadChange,
  onDismiss,
}: NotificationInboxProps) => {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const shell = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const refocusSearch = useRef(false);
  const pendingFocus = useRef<{ index: number; row: HTMLButtonElement; menu?: Element | null }>(null);
  const search = query.trim().toLocaleLowerCase();
  const visible = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => (!unread || item.unread) && matches(item, search)),
    }))
    .filter((group) => group.items.length > 0);
  const emptyInbox = unread ? "No unread notifications" : "You're all caught up";
  const rowSelector = "[data-notification-focus]";
  useLayoutEffect(() => {
    if (searchOpen) input.current?.focus();
    else if (refocusSearch.current) trigger.current?.focus();
    refocusSearch.current = false;
  }, [searchOpen]);
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    const document = shell.current?.ownerDocument;
    const active = document?.activeElement;
    const inMenu = pending.menu && active?.closest('[data-slot="menu-content"]') === pending.menu;
    const onRow = pending.row.closest("[data-inbox-row]")?.contains(active ?? null);
    if (active !== document?.body && !inMenu && !onRow) {
      pendingFocus.current = null;
      return;
    }
    if (pending.row.isConnected) return;
    pendingFocus.current = null;
    const rows = shell.current?.querySelectorAll<HTMLButtonElement>(rowSelector);
    const target = rows?.[Math.min(pending.index, rows.length - 1)] ?? input.current ?? trigger.current;
    target?.focus({ preventScroll: true });
  });
  const preserveFocus = (index: number) => {
    const row = shell.current?.querySelectorAll<HTMLButtonElement>(rowSelector)[index];
    if (!row) return;
    const menu = row.ownerDocument.activeElement?.closest('[data-slot="menu-content"]');
    pendingFocus.current = { index, row, menu };
  };

  return (
    <section ref={shell} aria-label="Notification inbox" css={stack}>
      <div
        css={[row, { justifyContent: "space-between", flexWrap: "nowrap", "& > .pstdio-inbox-search": { flex: 1 } }]}
      >
        {searchOpen ? (
          <SearchField
            className="pstdio-inbox-search"
            label="Search notifications"
            inputRef={input}
            value={query}
            onChange={setQuery}
            onClose={() => {
              refocusSearch.current = true;
              setQuery("");
              setSearchOpen(false);
            }}
          />
        ) : (
          <>
            <fieldset
              aria-label="Filter notifications"
              css={[
                row,
                {
                  border: 0,
                  margin: 0,
                  padding: 0,
                  gap: "var(--pstdio-space-2xs)",
                  "& > [aria-pressed=true]": { background: "var(--pstdio-surface-selected)" },
                },
              ]}
            >
              <Button data-size="xs" data-variant="ghost" aria-pressed={!unread} onClick={() => setUnread(false)}>
                All
              </Button>
              <Button data-size="xs" data-variant="ghost" aria-pressed={unread} onClick={() => setUnread(true)}>
                Unread
              </Button>
            </fieldset>
            <IconButton
              ref={trigger}
              aria-label="Search notifications"
              data-variant="ghost"
              onClick={() => setSearchOpen(true)}
            >
              <Search aria-hidden="true" />
            </IconButton>
          </>
        )}
      </div>
      {error && (
        <Alert role="alert" tone="error" end={onRetry && <Button onClick={onRetry}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {loading && <div role="status">Loading notifications…</div>}
      {!loading && !error && !visible.length && (
        <EmptyState>{search ? "No matching notifications" : emptyInbox}</EmptyState>
      )}
      {visible.length > 0 && (
        <ScrollArea css={{ border: 0, background: "transparent" }}>
          <ScrollAreaViewport css={{ maxBlockSize: "var(--pstdio-list-max-height)" }}>
            <ScrollAreaContent>
              {visible.map((group, groupIndex) => {
                const earlier = visible.slice(0, groupIndex).reduce((count, entry) => count + entry.items.length, 0);
                return (
                  <div key={group.id} css={{ paddingBlockEnd: "var(--pstdio-space-md)" }}>
                    <h3 css={[muted, { margin: 0, padding: "var(--pstdio-space-xs) var(--pstdio-space-sm)" }]}>
                      {group.label}
                    </h3>
                    <ul aria-label={group.label} css={{ padding: 0, margin: 0, listStyle: "none" }}>
                      {group.items.map((item, index) => (
                        <NotificationRow
                          key={item.id}
                          item={item}
                          onOpen={onOpen}
                          onAction={
                            onAction &&
                            ((entry, action) => {
                              preserveFocus(earlier + index);
                              onAction(entry, action);
                            })
                          }
                          onUnreadChange={
                            onUnreadChange &&
                            ((entry, next) => {
                              if (unread && !next) preserveFocus(earlier + index);
                              onUnreadChange(entry, next);
                            })
                          }
                          onDismiss={
                            onDismiss &&
                            ((entry) => {
                              preserveFocus(earlier + index);
                              onDismiss(entry);
                            })
                          }
                        />
                      ))}
                    </ul>
                  </div>
                );
              })}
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
