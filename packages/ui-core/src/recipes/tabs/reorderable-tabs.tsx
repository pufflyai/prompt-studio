/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react";
import { TreeRowMenu } from "../../components/tree-row-menu";
import { TruncatedLabel } from "../../components/truncated-label";
import type { DocumentTab } from "./document-tab";
import { closableTabItem, TabCloseButton } from "./tab-close";
import { type TabDropPoint, useTabReorder } from "./use-tab-reorder";

const reorderableTab = css({
  position: "relative",
  cursor: "pointer",
  touchAction: "pan-y",
  userSelect: "none",
  "&[data-dragged]": { opacity: 0.5 },
  "&[data-dragged], [data-dragging] &": { cursor: "grabbing" },
  "&[data-tab-outgoing]": { display: "none" },
});

const reorderableList = css({
  paddingInline: "var(--pstdio-space-xs)",
  '&[data-dragging], &[data-dragging] > [data-slot="tabs-tab"]': { cursor: "grabbing" },
});

const labelSurface = css({
  minInlineSize: 0,
  blockSize: "auto",
  padding: 0,
  border: 0,
  background: "transparent",
  color: "inherit",
  font: "inherit",
});

export type { TabDropPoint } from "./use-tab-reorder";

type IncomingTab = { tab: Pick<DocumentTab, "id" | "title" | "icon">; index?: number };

export interface ReorderableTabsProps<T extends DocumentTab> {
  tabs: readonly T[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  onReorder: (tabs: T[], movedId: string) => void;
  label?: string;
  incoming?: IncomingTab;
  outgoingId?: string;
  actions?: ReactNode;
  empty?: ReactNode;
  onClose?: (id: string) => void;
  focusWhenEmpty?: () => HTMLElement | null;
  getContextActions?: (id: string) => ComponentProps<typeof TreeRowMenu>["actions"];
  onDragOutside?: (id: string, point: TabDropPoint | null) => void;
  onDropOutside?: (id: string, point: TabDropPoint) => void;
}

export const ReorderableTabs = <T extends DocumentTab>({
  tabs,
  value,
  onValueChange,
  onReorder,
  label = "Reorderable documents",
  incoming,
  outgoingId,
  actions,
  empty,
  onClose,
  focusWhenEmpty,
  getContextActions,
  onDragOutside,
  onDropOutside,
}: ReorderableTabsProps<T>) => {
  const closing = useRef<string>(null);
  const reorder = useTabReorder({
    tabs,
    firstMovableIndex: (id) => Number(Boolean(tabs[0]?.preview && tabs[0].id !== id)),
    onDragOutside,
    onDropOutside,
    onMove: (id, target, edge) => {
      const moved = tabs.find((tab) => tab.id === id);
      if (!moved) return;
      const next = tabs.filter((tab) => tab.id !== id);
      next.splice(next.findIndex((tab) => tab.id === target) + Number(edge === "after"), 0, moved);
      onReorder(next, id);
    },
  });
  const { triggers } = reorder;

  useLayoutEffect(() => {
    if (!closing.current || tabs.some(({ id }) => id === closing.current)) return;
    closing.current = null;
    if (value) triggers.current.get(value)?.focus();
    else focusWhenEmpty?.()?.focus();
  }, [value, tabs, focusWhenEmpty, triggers]);

  const close = (id: string) => {
    closing.current = id;
    onClose?.(id);
  };

  const renderIncoming = ({ tab: { id, title, icon } }: IncomingTab) => {
    const tab = (
      <span key={`incoming:${id}`} data-slot="tabs-tab" data-incoming-tab aria-hidden="true">
        {icon}
        <span css={[labelSurface, { display: "block", overflow: "hidden", textOverflow: "ellipsis" }]}>{title}</span>
      </span>
    );
    if (!onClose) return tab;
    return (
      <div key={`incoming:${id}`} data-closable-tab css={closableTabItem} inert aria-hidden="true">
        {tab}
        <span data-tab-close />
      </div>
    );
  };

  const nodes = reorder.orderedTabs.map(({ id, title, icon, preview }, index) => {
    const dragProps = {
      "data-dragged": reorder.draggedId === id || undefined,
      "data-tab-outgoing": outgoingId === id || undefined,
    };
    const tabProps = reorder.tabProps(id, index);
    const contextActions = getContextActions?.(id);
    const shortcuts = ["Alt+ArrowLeft Alt+ArrowRight", onClose && "Delete", contextActions && "Shift+F10 ContextMenu"]
      .filter(Boolean)
      .join(" ");
    const tabContent = (
      <>
        {icon}
        <TruncatedLabel render={<span css={labelSurface} />} label={title} />
      </>
    );
    const tab = (
      <TabsTab
        key={id}
        value={id}
        css={[reorderableTab, preview && { fontStyle: "italic" }]}
        aria-keyshortcuts={shortcuts}
        data-tab-value={id}
        {...(!onClose && dragProps)}
        {...tabProps}
        onKeyDown={(event) => {
          if (onClose && event.key === "Delete") {
            event.preventDefault();
            event.stopPropagation();
            close(id);
            return;
          }
          tabProps.onKeyDown(event);
        }}
      >
        {tabContent}
      </TabsTab>
    );
    const trigger = contextActions ? (
      <TreeRowMenu key={id} render={tab} actions={contextActions}>
        {tabContent}
      </TreeRowMenu>
    ) : (
      tab
    );
    if (!onClose) return trigger;
    return (
      <div key={id} role="presentation" data-closable-tab css={[closableTabItem, reorderableTab]} {...dragProps}>
        {trigger}
        <TabCloseButton title={title} onClose={() => close(id)} />
      </div>
    );
  });
  if (incoming) nodes.splice(incoming.index ?? nodes.length, 0, renderIncoming(incoming));
  const list = (
    <TabsList aria-label={label} data-size="sm" css={reorderableList} {...reorder.listProps}>
      {nodes}
    </TabsList>
  );

  return (
    <>
      <Tabs value={value} onValueChange={onValueChange}>
        {actions ? (
          <div data-tab-tray>
            {list}
            {actions}
          </div>
        ) : (
          list
        )}
        {tabs.length === 0 && empty}
        {tabs.map(({ id, content }) => (
          <TabsPanel key={id} value={id}>
            {content}
          </TabsPanel>
        ))}
      </Tabs>
      <p role="status" data-slot="visually-hidden">
        {reorder.announcement}
      </p>
    </>
  );
};
