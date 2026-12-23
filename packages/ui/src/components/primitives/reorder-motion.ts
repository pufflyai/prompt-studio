// The insertion slot is a boundary in the original list. Keep the hit boxes
// there while the items between the source and that boundary make room.
export const reorderShift = (index: number, source: number, slot: number) => {
  if (index === source || source === slot) return 0;
  if (index >= slot && index < source) return 1;
  if (index > source && index < slot) return -1;
  return 0;
};

export const reorderPreview = (
  items: readonly { id: string }[],
  activeId?: string,
  drop?: { id: string; edge: "before" | "after" },
) => {
  const source = items.findIndex((item) => item.id === activeId);
  const target = items.findIndex((item) => item.id === drop?.id);
  const slot = target + Number(drop?.edge === "after");
  const valid = source >= 0 && target >= 0 && (slot < source || slot > source + 1);
  const shift = (index: number) => (valid ? reorderShift(index, source, slot) : 0);
  shift.placeholder = (index: number) => (valid && target === index ? drop?.edge : undefined);
  return shift;
};

interface DragMotion {
  isDragging: boolean;
  transform: { x: number; y: number } | null;
  activeNodeRect: { width: number; height: number } | null;
}

export const reorderMotion = (drag: DragMotion, shift: number, horizontal: boolean, gap?: "xs" | "2xs") => {
  const size = horizontal ? drag.activeNodeRect?.width : drag.activeNodeRect?.height;
  const displacement = (direction: number) =>
    gap ? `calc(${direction} * (${size}px + {spacing.${gap}}))` : `${direction * (size ?? 0)}px`;
  let offset = "";
  if (drag.isDragging && drag.transform) {
    offset = `${horizontal ? drag.transform.x : drag.transform.y}px`;
  } else if (shift && size) {
    offset = displacement(shift);
  }
  return {
    transform: offset ? `translate${horizontal ? "X" : "Y"}(${offset})` : undefined,
    _rtl: horizontal && !drag.isDragging && offset ? { transform: `translateX(${displacement(-shift)})` } : undefined,
    zIndex: drag.isDragging ? "docked" : undefined,
    pointerEvents: drag.isDragging ? "none" : undefined,
    transition: drag.isDragging || !drag.activeNodeRect ? "none" : "transform {durations.fast} {easings.enter}",
    _motionReduce: { transition: "none" },
  } as const;
};

// Native drags already carry a browser image of the item. Move only the
// contents of each hit area, after the browser has captured the source.
export const nativeReorderMotion = (offset: number, lifted: boolean, previewing: boolean) =>
  ({
    opacity: lifted ? 0 : undefined,
    transform: offset ? `translateY(${offset}px)` : undefined,
    pointerEvents: previewing ? "none" : undefined,
    transition: previewing ? "transform {durations.fast} {easings.enter}" : undefined,
    _motionReduce: { transition: "none" },
  }) as const;
