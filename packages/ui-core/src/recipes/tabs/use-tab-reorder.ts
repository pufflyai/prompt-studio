import { bindDrag, isRTL } from "@ui-sdk/core";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

type TabDrag = { tabId: string; slot?: number };

export interface TabDropPoint {
  x: number;
  y: number;
}

interface TabReorderOptions {
  tabs: readonly { id: string; title: string }[];
  onMove: (id: string, target: string, edge: "before" | "after") => void;
  onDragOutside?: (id: string, point: TabDropPoint | null) => void;
  onDropOutside?: (id: string, point: TabDropPoint) => void;
}

const inside = (element: HTMLElement, x: number, y: number) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return x >= left && x <= right && y >= top && y <= bottom;
};

export const useTabReorder = (options: TabReorderOptions) => {
  const { tabs } = options;
  const latest = useRef(options);
  const list = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(null);
  useLayoutEffect(() => {
    latest.current = options;
  });
  useLayoutEffect(() => () => stop.current?.(), []);
  const [drag, setDrag] = useState<TabDrag>();
  const [announcement, setAnnouncement] = useState("");
  const focusTab = useRef<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());

  useLayoutEffect(() => {
    const id = focusTab.current;
    if (!id || !tabs.some((tab) => tab.id === id)) return;
    focusTab.current = null;
    triggers.current.get(id)?.focus();
  }, [tabs]);

  const move = (id: string, destination: number) => {
    const { tabs, onMove } = latest.current;
    const index = tabs.findIndex((tab) => tab.id === id);
    if (index < 0 || destination < 0 || destination >= tabs.length || index === destination) return;
    const moved = tabs[index];
    focusTab.current = id;
    onMove(id, tabs[destination].id, destination < index ? "before" : "after");
    setAnnouncement(`${moved.title} moved to position ${destination + 1} of ${tabs.length}.`);
  };

  const dropSlot = (clientX: number, tabId: string, element: HTMLElement) => {
    const { tabs } = latest.current;
    const rtl = isRTL(element);
    const before = tabs.findIndex(({ id }) => {
      const trigger = triggers.current.get(id);
      const rect = (trigger?.closest("[data-closable-tab]") ?? trigger)?.getBoundingClientRect();
      if (!rect) return false;
      const midpoint = rect.left + rect.width / 2;
      return rtl ? clientX > midpoint : clientX < midpoint;
    });
    const slot = before < 0 ? tabs.length : before;
    const source = tabs.findIndex(({ id }) => id === tabId);
    if (slot !== source && slot !== source + 1) return slot;
  };

  const drop = (id: string, element: HTMLElement, point: TabDropPoint) => {
    const { tabs, onDropOutside } = latest.current;
    const index = tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    if (!inside(element, point.x, point.y)) {
      onDropOutside?.(id, point);
      return;
    }
    const slot = dropSlot(point.x, id, element);
    if (slot !== undefined) move(id, slot > index ? slot - 1 : slot);
  };

  const listProps = { ref: list, "data-dragging": Boolean(drag) || undefined };

  const tabProps = (id: string, index: number) => ({
    ref: (element: HTMLButtonElement | null) => {
      if (element) triggers.current.set(id, element);
      else triggers.current.delete(id);
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const rtl = isRTL(event.currentTarget);
      move(id, index + ((event.key === "ArrowRight") !== rtl ? 1 : -1));
    },
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      const element = list.current;
      if (!element || !event.isPrimary || event.button !== 0 || (tabs.length < 2 && !options.onDropOutside)) return;
      stop.current?.();
      let started = false;
      stop.current = bindDrag(event.currentTarget, event.nativeEvent, {
        threshold: 5,
        cancelOnEscape: true,
        onStart: () => {
          started = true;
        },
        onMove: ({ x, y }) => {
          const inList = inside(element, x, y);
          const slot = inList ? dropSlot(x, id, element) : undefined;
          latest.current.onDragOutside?.(id, inList ? null : { x, y });
          setDrag((current) => (current?.tabId === id && current.slot === slot ? current : { tabId: id, slot }));
        },
        onEnd: (pointer, canceled) => {
          stop.current = null;
          if (!started) return;
          if (!canceled) drop(id, element, { x: pointer.clientX, y: pointer.clientY });
          latest.current.onDragOutside?.(id, null);
          setDrag(undefined);
        },
      });
    },
  });

  const indicator = (id: string, index: number, slot = drag?.slot) => {
    let edge: "before" | "after" | undefined;
    if (slot === index) edge = "before";
    else if (slot === tabs.length && index === tabs.length - 1) edge = "after";
    return { "data-dragged": drag?.tabId === id || undefined, "data-drop-edge": edge };
  };

  return { announcement, triggers, listProps, tabProps, indicator };
};
