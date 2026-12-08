import { bindDrag, bindDragPreview, type DragPreview } from "@ui-sdk/core";
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

const itemSelector = "[data-navigation-item]";
const rowFor = (item: HTMLElement) => item.querySelector<HTMLElement>(':scope > [data-slot="tree-label"]') ?? item;
const previewRow = (row: HTMLElement, origin: { x: number; y: number }) => {
  const preview = bindDragPreview(row, origin);
  const style = getComputedStyle(row);
  Object.assign(preview.el.style, {
    display: style.display,
    alignItems: style.alignItems,
    gap: style.gap,
    backgroundColor: style.getPropertyValue("--pstdio-panel-background").trim() || style.backgroundColor,
    boxShadow: `0 0 0 1px ${style.getPropertyValue("--pstdio-border-subtle").trim() || style.color}`,
  });
  return preview;
};

const keyOf = (item: HTMLElement) => item.dataset.navigationItem ?? "";
const shift = (item: HTMLElement, axis: "x" | "y") =>
  Number.parseFloat(getComputedStyle(item).translate.split(" ")[axis === "x" ? 0 : 1]) || 0;

const direction = (element: HTMLElement, axis: "x" | "y") =>
  axis === "x" && getComputedStyle(element).direction === "rtl" ? -1 : 1;

const rowMiddle = (item: HTMLElement, axis: "x" | "y") => {
  const bounds = rowFor(item).getBoundingClientRect();
  const length = axis === "x" ? bounds.width : bounds.height;
  return bounds[axis] - shift(item, axis) + length / 2;
};

const samePoint = (from: { x: number; y: number } | undefined, to: { x: number; y: number }) =>
  from && Math.abs(from.x - to.x) <= 1 && Math.abs(from.y - to.y) <= 1;

const moveTo = (order: readonly string[], key: string, index: number) => {
  if (index < 0 || index >= order.length || order.indexOf(key) === index) return order;
  const next = order.filter((item) => item !== key);
  next.splice(index, 0, key);
  return next;
};

interface Draft {
  key: string;
  order: readonly string[];
}

interface TreeDrop {
  target: HTMLElement;
  placement: "before" | "after" | "inside" | "end";
  commit: () => void;
}

export interface TreeFlowOptions {
  onReorder?: (order: readonly string[]) => void;
  axis?: "x" | "y";
  reorderSiblings?: boolean;
  /** Resolve the target from current geometry. Only commit may change the tree. */
  resolveDropItem?: (value: string, point: { x: number; y: number }) => TreeDrop | undefined;
}

export const useTreeFlow = <Host extends HTMLElement = HTMLDivElement>(
  items: readonly string[],
  label: (id: string) => string,
  enabled: boolean,
  { onReorder, resolveDropItem, axis = "y", reorderSiblings = true }: TreeFlowOptions = {},
) => {
  const [saved, setSaved] = useState(items);
  const [draft, setDraft] = useState<Draft>();
  const [announcement, announce] = useState("");
  const list = useRef<Host>(null);
  const stop = useRef<() => void>(null);
  const restoreFocus = useRef<HTMLElement>(null);
  const snapshot = useRef<Map<HTMLElement, number>>(null);
  const animations = useRef(new Map<HTMLElement, Animation>());
  const known = new Set(items);
  const lastOrder = draft?.order ?? (onReorder || !reorderSiblings ? items : saved);
  const previous = new Set(lastOrder);
  const order = [...lastOrder.filter((id) => known.has(id)), ...items.filter((id) => !previous.has(id))];

  useEffect(() => {
    const running = animations.current;
    return () => {
      stop.current?.();
      for (const animation of running.values()) animation.cancel();
      running.clear();
    };
  }, []);

  useLayoutEffect(() => {
    restoreFocus.current?.focus({ preventScroll: true });
    restoreFocus.current = null;
    const before = snapshot.current;
    snapshot.current = null;
    if (!before?.size || !list.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tokens = getComputedStyle(list.current);
    const time = tokens.getPropertyValue("--pstdio-motion-panel-open").trim();
    const duration = Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000);
    if (!duration) return;
    const easing = tokens.getPropertyValue("--pstdio-motion-enter").trim() || "ease-out";
    for (const [item, top] of before) {
      animations.current.get(item)?.cancel();
      animations.current.delete(item);
      if (!item.isConnected) continue;
      const delta = top - item.getBoundingClientRect()[axis];
      if (Math.abs(delta) < 1) continue;
      const animation = item.animate(
        [{ translate: axis === "x" ? `${delta}px 0` : `0 ${delta}px` }, { translate: "0 0" }],
        { duration, easing },
      );
      animations.current.set(item, animation);
      animation.onfinish = () => {
        if (animations.current.get(item) === animation) animations.current.delete(item);
      };
    }
  });

  const remember = (nodes: readonly HTMLElement[], dragged?: string) => {
    snapshot.current = new Map(
      nodes.filter((item) => keyOf(item) !== dragged).map((item) => [item, item.getBoundingClientRect()[axis]]),
    );
    const focus = list.current?.ownerDocument.activeElement;
    if (focus instanceof HTMLElement && list.current?.contains(focus)) restoreFocus.current = focus;
  };

  const commit = (next: readonly string[], key: string) => {
    if (onReorder) onReorder(next);
    else setSaved(next);
    announce(`${label(key)} moved to position ${next.indexOf(key) + 1} of ${next.length}.`);
  };

  const nodeList = (host: HTMLElement, keys: readonly string[]) => {
    const siblings = new Set(keys);
    return [...host.querySelectorAll<HTMLElement>(itemSelector)].filter((item) => siblings.has(keyOf(item)));
  };

  const itemProps = (key: string) => {
    if (!enabled) return {};
    return {
      "data-navigation-item": key,
      "data-navigation-dragging": draft?.key === key || undefined,
      onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
        const [backward, forward] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (!reorderSiblings || !event.altKey || (event.key !== backward && event.key !== forward)) return;
        if ((event.target as Element).closest(itemSelector) !== event.currentTarget || draft) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === backward ? -1 : 1;
        const index = order.indexOf(key) + direction(event.currentTarget, axis) * step;
        const next = moveTo(order, key, index);
        if (next === order || !list.current) return;
        remember(nodeList(list.current, order));
        commit(next, key);
      },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const host = list.current;
        if (!host || !event.isPrimary || event.button !== 0 || (order.length < 2 && !resolveDropItem)) return;
        const item = event.currentTarget;
        const row = rowFor(item);
        if (!(event.target instanceof Node) || !row.contains(event.target)) return;
        event.stopPropagation();
        stop.current?.();
        const origin = { x: event.clientX, y: event.clientY };
        let next: readonly string[] = order;
        let preview: DragPreview | undefined;
        let marker: TreeDrop | undefined;
        let lastPoint: { x: number; y: number } | undefined;
        const nested = Boolean(host.closest("[data-navigation-value]"));
        const mark = (drop?: TreeDrop) => {
          if (drop?.target !== marker?.target || drop?.placement !== marker?.placement) {
            marker?.target.removeAttribute("data-navigation-drop");
            if (drop) drop.target.dataset.navigationDrop = drop.placement;
          }
          const departing = nested && drop && drop.placement !== "inside" && !host.contains(drop.target);
          item.toggleAttribute("data-navigation-departing", Boolean(departing));
          marker = drop;
        };
        const dropAt = (point: { x: number; y: number }) => {
          if (samePoint(lastPoint, point) && marker?.target.isConnected) return marker;
          return resolveDropItem?.(key, point);
        };
        const document = item.ownerDocument;
        const refreshDropAfterScroll = () => {
          if (lastPoint && resolveDropItem) mark(resolveDropItem(key, lastPoint));
        };
        const stopWatchingScroll = () => document.removeEventListener("scroll", refreshDropAfterScroll, true);
        const inside = (x: number, y: number) => {
          const bounds = host.getBoundingClientRect();
          return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
        };
        const release = bindDrag(item, event.nativeEvent, {
          threshold: 6,
          cancelOnEscape: true,
          onStart: () => {
            preview = previewRow(row, origin);
            if (resolveDropItem) document.addEventListener("scroll", refreshDropAfterScroll, true);
            setDraft({ key, order });
          },
          onMove: ({ x, y }) => {
            preview?.move(x, y);
            lastPoint = { x, y };
            const drop = resolveDropItem?.(key, lastPoint);
            mark(drop);
            if (!reorderSiblings || !inside(x, y) || drop) return;
            const point = axis === "x" ? x : y;
            const progression = direction(host, axis);
            const nodes = nodeList(host, order);
            const index = nodes.filter(
              (node) => keyOf(node) !== key && (point - rowMiddle(node, axis)) * progression > 0,
            ).length;
            const reordered = moveTo(next, key, index);
            if (next === reordered) return;
            remember(nodes, key);
            next = reordered;
            setDraft({ key, order: next });
          },
          onEnd: (pointer, canceled) => {
            stop.current = null;
            stopWatchingScroll();
            if (!preview) return;
            preview.remove();
            const point = { x: pointer.clientX, y: pointer.clientY };
            const drop = canceled ? undefined : dropAt(point);
            mark();
            drop?.commit();
            if (next !== order) {
              if (!drop && !canceled && inside(pointer.clientX, pointer.clientY)) commit(next, key);
              else remember(nodeList(host, order), key);
            }
            setDraft(undefined);
          },
        });
        stop.current = () => {
          stopWatchingScroll();
          release();
          preview?.remove();
          mark();
        };
      },
    };
  };

  return { order, list, itemProps, announcement };
};
