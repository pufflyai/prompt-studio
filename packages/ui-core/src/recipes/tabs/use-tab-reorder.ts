import { bindDrag, bindDragPreview, type DragPreview, isRTL } from "@ui-sdk/core";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

interface ReorderableTab {
  id: string;
  title: string;
}

export interface TabDropPoint {
  x: number;
  y: number;
}

interface TabReorderOptions<T extends ReorderableTab> {
  tabs: readonly T[];
  onMove: (id: string, target: string, edge: "before" | "after") => void;
  firstMovableIndex?: (id: string) => number;
  onDragOutside?: (id: string, point: TabDropPoint | null) => void;
  onDropOutside?: (id: string, point: TabDropPoint) => void;
}

const tabItem = (trigger: HTMLElement) => trigger.closest<HTMLElement>("[data-closable-tab]") ?? trigger;

const inStrip = (list: HTMLElement, { x, y }: TabDropPoint) => {
  const tray = list.closest("[data-tab-tray]") ?? list;
  const target = list.ownerDocument.elementFromPoint(x, y);
  const pane = tray.closest<HTMLElement>("[data-workbench-pane]")?.dataset.workbenchPane;
  return tray.contains(target) && !tray.closest(`[data-dock-boundary="${pane}"][data-tab-preview-edge]`);
};

const withTabMoved = <T extends ReorderableTab>(tabs: readonly T[], id: string, index?: number) => {
  const from = tabs.findIndex((tab) => tab.id === id);
  if (index === undefined || from < 0 || from === index) return tabs;
  const reordered = tabs.filter((tab) => tab.id !== id);
  reordered.splice(index, 0, tabs[from]);
  return reordered;
};

export const useTabReorder = <T extends ReorderableTab>(options: TabReorderOptions<T>) => {
  const { tabs } = options;
  const latest = useRef(options);
  const list = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(null);
  const restoreFocus = useRef<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const [drag, setDrag] = useState<{ id: string; index?: number }>();
  const [announcement, setAnnouncement] = useState("");

  useLayoutEffect(() => {
    latest.current = options;
    if (restoreFocus.current) triggers.current.get(restoreFocus.current)?.focus({ preventScroll: true });
    restoreFocus.current = null;
  });
  useLayoutEffect(() => () => stop.current?.(), []);

  const move = (id: string, destination: number) => {
    const { tabs, onMove } = latest.current;
    const index = tabs.findIndex((tab) => tab.id === id);
    if (index < 0 || destination < 0 || destination >= tabs.length || index === destination) return;
    restoreFocus.current = id;
    onMove(id, tabs[destination].id, destination < index ? "before" : "after");
    setAnnouncement(`${tabs[index].title} moved to position ${destination + 1} of ${tabs.length}.`);
  };

  const destinationAt = (element: HTMLElement, id: string, point: TabDropPoint) => {
    if (!inStrip(element, point)) return;
    const rtl = isRTL(element);
    const index = latest.current.tabs.filter((tab) => {
      const trigger = triggers.current.get(tab.id);
      if (tab.id === id || !trigger) return false;
      const rect = tabItem(trigger).getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      return rtl ? point.x < midpoint : point.x > midpoint;
    }).length;
    return Math.max(index, latest.current.firstMovableIndex?.(id) ?? 0);
  };

  const tabProps = (id: string, index: number) => ({
    ref: (element: HTMLButtonElement | null) => {
      if (element) triggers.current.set(id, element);
      else triggers.current.delete(id);
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (drag) return;
      const rtl = isRTL(event.currentTarget);
      move(id, index + ((event.key === "ArrowRight") !== rtl ? 1 : -1));
    },
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      const element = list.current;
      if (!element || !event.isPrimary || event.button !== 0 || (tabs.length < 2 && !options.onDropOutside)) return;
      stop.current?.();
      const trigger = event.currentTarget;
      const origin = { x: event.clientX, y: event.clientY };
      let preview: DragPreview | undefined;
      let outside = false;
      const release = bindDrag(element.ownerDocument.documentElement, event.nativeEvent, {
        threshold: 6,
        cancelOnEscape: true,
        onStart: () => {
          preview = bindDragPreview(tabItem(trigger), origin);
          preview.el.style.backgroundColor = "var(--ui-muted)";
          for (const tab of preview.el.querySelectorAll("[data-tab-value]")) tab.removeAttribute("data-tab-value");
          preview.el.removeAttribute("data-tab-value");
        },
        onMove: ({ x, y }) => {
          preview?.move(x, y);
          const index = destinationAt(element, id, { x, y });
          if (index === undefined || outside) latest.current.onDragOutside?.(id, index === undefined ? { x, y } : null);
          outside = index === undefined;
          setDrag((current) => (current?.id === id && current.index === index ? current : { id, index }));
        },
        onEnd: (pointer, canceled) => {
          stop.current = null;
          if (!preview) return;
          preview.remove();
          if (canceled) restoreFocus.current = id;
          else {
            const point = { x: pointer.clientX, y: pointer.clientY };
            const index = destinationAt(element, id, point);
            if (index === undefined) latest.current.onDropOutside?.(id, point);
            else move(id, index);
          }
          if (outside) latest.current.onDragOutside?.(id, null);
          setDrag(undefined);
        },
      });
      stop.current = () => {
        release();
        preview?.remove();
      };
    },
  });

  return {
    announcement,
    triggers,
    listProps: { ref: list, "data-dragging": Boolean(drag) || undefined },
    tabProps,
    draggedId: drag?.id,
    orderedTabs: drag ? withTabMoved(tabs, drag.id, drag.index) : tabs,
  };
};
