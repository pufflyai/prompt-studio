import { bindDrag, bindDragPreview, type DragPreview } from "@ui-sdk/core";
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

const itemSelector = "[data-navigation-item]";
const rowFor = (item: HTMLElement) => item.querySelector<HTMLElement>(':scope > [data-slot="tree-label"]') ?? item;
const keyOf = (item: HTMLElement) => item.dataset.navigationItem ?? "";
const shift = (item: HTMLElement) => Number.parseFloat(getComputedStyle(item).translate.split(" ")[1]) || 0;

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

export interface TreeFlowOptions {
  onReorder?: (order: readonly string[]) => void;
  /** Resolve a destination from current geometry. Only the returned callback may change the tree. */
  resolveDropItem?: (value: string, point: { x: number; y: number }) => (() => void) | undefined;
}

export const useTreeFlow = (
  items: readonly string[],
  label: (id: string) => string,
  enabled: boolean,
  { onReorder, resolveDropItem }: TreeFlowOptions = {},
) => {
  const [saved, setSaved] = useState(items);
  const [draft, setDraft] = useState<Draft>();
  const [announcement, announce] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(null);
  const restoreFocus = useRef<HTMLElement>(null);
  const snapshot = useRef<Map<HTMLElement, number>>(null);
  const animations = useRef(new Map<HTMLElement, Animation>());
  const known = new Set(items);
  const lastOrder = draft?.order ?? (onReorder ? items : saved);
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
      const delta = top - item.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) continue;
      const animation = item.animate([{ translate: `0 ${delta}px` }, { translate: "0 0" }], { duration, easing });
      animations.current.set(item, animation);
      animation.onfinish = () => {
        if (animations.current.get(item) === animation) animations.current.delete(item);
      };
    }
  });

  const remember = (nodes: readonly HTMLElement[], dragged?: string) => {
    snapshot.current = new Map(
      nodes.filter((item) => keyOf(item) !== dragged).map((item) => [item, item.getBoundingClientRect().top]),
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
        if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        if ((event.target as Element).closest(itemSelector) !== event.currentTarget || draft) return;
        event.preventDefault();
        event.stopPropagation();
        const index = order.indexOf(key) + (event.key === "ArrowUp" ? -1 : 1);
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
        const inside = (x: number, y: number) => {
          const bounds = host.getBoundingClientRect();
          return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
        };
        const release = bindDrag(item, event.nativeEvent, {
          threshold: 6,
          cancelOnEscape: true,
          onStart: () => {
            preview = bindDragPreview(row, origin);
            setDraft({ key, order });
          },
          onMove: ({ x, y }) => {
            preview?.move(x, y);
            if (!inside(x, y) || resolveDropItem?.(key, { x, y })) return;
            const nodes = nodeList(host, order);
            const index = nodes.filter((node) => {
              if (keyOf(node) === key) return false;
              const bounds = rowFor(node).getBoundingClientRect();
              return y > bounds.top - shift(node) + bounds.height / 2;
            }).length;
            const reordered = moveTo(next, key, index);
            if (next === reordered) return;
            remember(nodes, key);
            next = reordered;
            setDraft({ key, order: next });
          },
          onEnd: (pointer, canceled) => {
            stop.current = null;
            if (!preview) return;
            preview.remove();
            const drop = canceled ? undefined : resolveDropItem?.(key, { x: pointer.clientX, y: pointer.clientY });
            drop?.();
            if (next !== order) {
              if (!drop && !canceled && inside(pointer.clientX, pointer.clientY)) commit(next, key);
              else remember(nodeList(host, order), key);
            }
            setDraft(undefined);
          },
        });
        stop.current = () => {
          release();
          preview?.remove();
        };
      },
    };
  };

  return { order, list, itemProps, announcement };
};
