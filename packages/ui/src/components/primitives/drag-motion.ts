import { type CollisionDetection, closestCenter, type Modifier } from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import type { RefObject } from "react";

const GLIDE_MS = 200;
const REVEAL_MS = 300;
const GLIDE_EASING = "cubic-bezier(0.2, 0, 0, 1)";
// How far past its lane a pointer travels before the item is entirely free.
const LANE_EXIT = 48;

type Axis = "x" | "y";
interface Lane {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Share of sideways movement an item follows: none inside its lane, easing to all of it well outside. */
export const laneFreedom = (point: { x: number; y: number }, lane: Lane, axis: Axis) => {
  const outside =
    axis === "y"
      ? Math.max(lane.left - point.x, point.x - lane.right)
      : Math.max(lane.top - point.y, point.y - lane.bottom);
  return Math.max(0, Math.min(1, outside / LANE_EXIT));
};

/**
 * Keeps a dragged item on the list's own axis. An item that can leave its list
 * follows the pointer once it is dragged out.
 */
export const lockToAxis =
  (axis: Axis, canLeave = false): Modifier =>
  ({ transform, activatorEvent, activeNodeRect }) => {
    const start = canLeave && activatorEvent && getEventCoordinates(activatorEvent);
    const freedom =
      start && activeNodeRect
        ? laneFreedom({ x: start.x + transform.x, y: start.y + transform.y }, activeNodeRect, axis)
        : 0;
    return axis === "y" ? { ...transform, x: transform.x * freedom } : { ...transform, y: transform.y * freedom };
  };

/** Slides an item along a strip without leaving either end. */
export const slideWithin =
  (strip: RefObject<Element | null>, axis: Axis = "x"): Modifier =>
  ({ transform, activeNodeRect: item }) => {
    const bounds = strip.current?.getBoundingClientRect();
    const held = { ...transform, [axis === "x" ? "y" : "x"]: 0 };
    if (!bounds || !item) return held;
    const [start, end] =
      axis === "x"
        ? [bounds.left - item.left, bounds.right - item.right]
        : [bounds.top - item.top, bounds.bottom - item.bottom];
    return { ...held, [axis]: Math.max(start, Math.min(transform[axis], end)) };
  };

/** Brings a pointer that drifted off a strip back to the nearest point on it. */
export const holdInLane = <T extends { x: number; y: number }>(point: T, lane: Lane | undefined): T =>
  lane
    ? {
        ...point,
        x: Math.max(lane.left, Math.min(point.x, lane.right)),
        y: Math.max(lane.top, Math.min(point.y, lane.bottom)),
      }
    : point;

/**
 * Picks the item beside the pointer on the list's axis. An item held in its lane
 * keeps its place in the list however far the pointer drifts to the side.
 */
export const nearestInLane =
  (axis: Axis, strip?: RefObject<Element | null>): CollisionDetection =>
  (args) => {
    if (!args.pointerCoordinates) return closestCenter(args);
    const pointer = holdInLane(args.pointerCoordinates, strip?.current?.getBoundingClientRect())[axis];
    let nearest: { id: string | number; distance: number } | undefined;
    for (const { id } of args.droppableContainers) {
      const rect = args.droppableRects.get(id);
      if (!rect) continue;
      const [start, end] = axis === "x" ? [rect.left, rect.right] : [rect.top, rect.bottom];
      const distance = Math.max(start - pointer, pointer - end, 0);
      if (!nearest || distance < nearest.distance) nearest = { id, distance };
    }
    return nearest ? [{ id: nearest.id }] : [];
  };

const glides = new Set<Animation>();
/** A new drag measures the list, so finish anything still settling from the last one. */
export const finishGlides = () => {
  for (const glide of glides) glide.finish();
};

/** A zoomed canvas draws an element larger or smaller than its layout. */
const scaleOf = (element: Element, drawn: DOMRect) =>
  drawn.width / ((element as HTMLElement).offsetWidth || drawn.width) || 1;

/** Moves an element from where it was drawn to where it now belongs. */
export const glideFrom = (element: Element, from: { left: number; top: number }, lifted = false) => {
  // Continue from wherever an unfinished glide has brought the element.
  for (const glide of glides) if ((glide.effect as KeyframeEffect | null)?.target === element) glide.cancel();
  const to = element.getBoundingClientRect();
  const scale = scaleOf(element, to);
  const x = (from.left - to.left) / scale;
  const y = (from.top - to.top) / scale;
  // An item dropped where it already belongs stays put, above the neighbors still sliding past it.
  if (!element.animate || !to.width || (!lifted && Math.hypot(x, y) < 1)) return;
  if (element.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const zIndex = lifted ? { zIndex: 1 } : {};
  const glide = element.animate(
    [
      { translate: `${x}px ${y}px`, ...zIndex },
      { translate: "0px 0px", ...zIndex },
    ],
    {
      duration: GLIDE_MS,
      easing: GLIDE_EASING,
    },
  );
  glides.add(glide);
  glide.onfinish = glide.oncancel = () => glides.delete(glide);
};

type ItemId = string | number;

/** Runs an extra animation beside a glide, so that a new drag finishes both. */
const animate = (element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
  const animation = element.animate(keyframes, options);
  glides.add(animation);
  animation.onfinish = animation.oncancel = () => glides.delete(animation);
  return animation;
};

/** Brings the picture of a dragged item home. It stays above the list, so no row or scroll edge cuts it off. */
const landImage = (image: HTMLElement, item: Element | undefined) => {
  const from = image.getBoundingClientRect();
  const to = item?.getBoundingClientRect();
  const still = image.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!item?.animate || !to?.width || still) return image.remove();
  animate(item, [{ opacity: 0 }, { opacity: 0 }], { duration: GLIDE_MS });
  // The surface behind the item fades as it arrives, so the swap for the real item does not show.
  animate(image, [{}, { backgroundColor: "transparent" }], { duration: GLIDE_MS, easing: "ease-in", fill: "forwards" });
  const landing = animate(image, [{}, { translate: `${to.left - from.left}px ${to.top - from.top}px` }], {
    duration: GLIDE_MS,
    easing: GLIDE_EASING,
    fill: "forwards",
  });
  landing.onfinish = landing.oncancel = () => {
    glides.delete(landing);
    image.remove();
  };
};

interface SettleInput {
  activeId: ItemId;
  /** The dragged item as it is drawn at release. */
  lifted: Element;
  /** `lifted` is a picture of the item, which goes away once it has landed. */
  image?: boolean;
  /** The items are a whole list that may fold or unfold, rather than only the neighbors that make room. */
  list?: boolean;
  items: () => Iterable<readonly [ItemId, Element]>;
}

/**
 * Notes where a list is drawn when a drag starts or ends. The returned function runs once
 * the new order has rendered, and glides every item from there to its place.
 */
export const settleList = ({ activeId, lifted, image, list, items }: SettleInput) => {
  const from = lifted.getBoundingClientRect();
  const reach = list ? Infinity : 2 * Math.max(from.width, from.height);
  const before = new Map([...items()].map(([id, element]) => [id, element.getBoundingClientRect()]));
  return () => {
    const after = new Map(items());
    const moved = after.get(activeId);
    if (image) landImage(lifted as HTMLElement, moved);
    else if (moved) glideFrom(moved, from, true);
    for (const [id, element] of after) {
      if (id === activeId || moved?.contains(element)) continue;
      const rect = before.get(id);
      if (!rect) {
        // A row that was folded away appears once the others have made room for it.
        if (list) animate(element, [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, {}], { duration: REVEAL_MS });
        continue;
      }
      // Making room moves a neighbor by about one item. Anything further is a new layout.
      const to = element.getBoundingClientRect();
      if (Math.hypot(rect.left - to.left, rect.top - to.top) <= reach) glideFrom(element, rect);
    }
  };
};

const identifiers = [
  "id",
  "name",
  "autofocus",
  "data-testid",
  "data-tree-list-sortable-id",
  "data-tree-list-focus-id",
  "data-tree-list-node-id",
  "data-workbench-tab",
  "data-queued-follow-up-id",
  "data-action-bar-item",
  "data-status-bar-item",
  "data-workbench-panel",
  "data-workbench-panel-header",
  "data-workbench-panel-drag",
  "data-workbench-view",
  "data-dragging",
  "data-item-id",
  "data-board-key",
  "data-reorder-item",
];

/** Paints a dragged item outside clipped scroll areas, without its identity or live frames. */
export const cloneDragged = (source: HTMLElement) => {
  const image = source.cloneNode(true) as HTMLElement;
  for (const element of image.querySelectorAll("iframe, object, embed, script")) element.remove();
  const selector = identifiers.map((attribute) => `[${attribute}]`).join(",");
  for (const element of [image, ...image.querySelectorAll(selector)]) {
    for (const attribute of identifiers) element.removeAttribute(attribute);
  }
  // A copy must not inherit the live item's own movement.
  Object.assign(image.style, {
    opacity: "1",
    transform: "none",
    translate: "none",
    animation: "none",
    inset: "auto",
    position: "relative",
    transition: "none",
  });
  return image;
};

interface NativeDragInput {
  dataTransfer: DataTransfer;
  clientX: number;
  clientY: number;
  source: HTMLElement;
  /** Keeps the item on this axis. Without one it follows the pointer freely. */
  axis?: Axis;
  /** Lets the item off its axis once the pointer leaves the list. */
  canLeave?: boolean;
  id: string;
  /** Holds the items, each marked with `data-reorder-item`. */
  list?: Element | null;
}

/**
 * Browsers draw a faded copy that follows native drags freely and vanishes on release.
 * Carry the item ourselves so it stays solid, keeps to its lane and glides into place.
 */
export const carryNativeDrag = (input: NativeDragInput) => {
  const { source, axis, canLeave, id, list } = input;
  finishGlides();
  const document = source.ownerDocument;
  const window = document.defaultView!;
  const start = source.getBoundingClientRect();
  const scale = scaleOf(source, start);
  const blank = document.createElement("canvas");
  blank.width = 1;
  blank.height = 1;
  input.dataTransfer.setDragImage?.(blank, 0, 0);

  const carrier = document.createElement("div");
  carrier.dataset.dragImage = "";
  carrier.inert = true;
  carrier.setAttribute("aria-hidden", "true");
  Object.assign(carrier.style, {
    position: "fixed",
    left: `${start.left}px`,
    top: `${start.top}px`,
    width: `${start.width / scale}px`,
    height: `${start.height / scale}px`,
    transformOrigin: "0 0",
    transform: `scale(${scale})`,
    pointerEvents: "none",
    zIndex: "var(--chakra-z-index-overlay)",
    background: "var(--chakra-colors-bg)",
    borderRadius: "var(--chakra-radii-xs)",
    boxShadow: "var(--chakra-shadows-md)",
  });
  carrier.append(cloneDragged(source));
  document.body.append(carrier);

  const move = (event: DragEvent) => {
    // Some browsers report the origin while the pointer is outside the window.
    if (!event.clientX && !event.clientY) return;
    let x = event.clientX - input.clientX;
    let y = event.clientY - input.clientY;
    if (axis) {
      const freedom = canLeave ? laneFreedom({ x: event.clientX, y: event.clientY }, start, axis) : 0;
      if (axis === "y") x *= freedom;
      else y *= freedom;
    }
    carrier.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const detach = () => {
    document.removeEventListener("drag", move, true);
    document.removeEventListener("dragover", move, true);
    document.removeEventListener("drop", finish, true);
    document.removeEventListener("dragend", finish, true);
  };
  const finish = () => {
    detach();
    // The drop renders before the next frame, so the item never shows in two places.
    window.requestAnimationFrame(
      settleList({
        activeId: id,
        lifted: carrier,
        image: true,
        items: () =>
          [...(list?.querySelectorAll<HTMLElement>("[data-reorder-item]") ?? [])].map(
            (element) => [element.dataset.reorderItem!, element] as const,
          ),
      }),
    );
  };
  // Frames swallow dragover; the source still receives drag.
  document.addEventListener("drag", move, true);
  document.addEventListener("dragover", move, true);
  document.addEventListener("drop", finish, true);
  document.addEventListener("dragend", finish, true);
  return () => {
    detach();
    carrier.remove();
  };
};
