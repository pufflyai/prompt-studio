import {
  measureElement as measureRenderedElement,
  useVirtualizer as useTanStackVirtualizer,
} from "@tanstack/react-virtual";
import { useLayoutEffect, useReducer } from "react";
import { observeLaidOutOffset } from "./observe-laid-out-offset";

type VirtualizerOptions<TScrollElement extends Element, TItemElement extends Element> = Omit<
  Parameters<typeof useTanStackVirtualizer<TScrollElement, TItemElement>>[0],
  "useFlushSync"
>;

export const useVirtualizer = <TScrollElement extends Element, TItemElement extends Element>(
  options: VirtualizerOptions<TScrollElement, TItemElement>,
) => {
  // Callers pass a scroll element that a parent owns, and the parent gets its ref after this hook's
  // layout effects run. Render once more before paint so the first frame already has rows. Showing a
  // hidden Activity attaches refs and runs these effects again, so every pass needs its own render.
  const [, renderAgain] = useReducer((passes: number) => passes + 1, 0);
  useLayoutEffect(() => renderAgain(), []);
  const measure = options.measureElement ?? measureRenderedElement;
  const virtualizer = useTanStackVirtualizer<TScrollElement, TItemElement>({
    ...options,
    // A row under a hidden ancestor, such as a retained workbench panel, has no layout and measures 0.
    // Keep its known size, or the list draws the wrong rows when it is shown again. A row hidden on
    // purpose therefore keeps its height; no caller hides single rows.
    measureElement: (element, entry, instance) => {
      // ResizeObserver already measured visible rows. Reading their rects again during
      // split-panel motion forces another layout for every row on every animation frame.
      const observedSize = instance.options.horizontal ? entry?.contentRect.width : entry?.contentRect.height;
      if ((observedSize ?? 0) > 0 || element.getClientRects().length > 0) return measure(element, entry, instance);
      const index = instance.indexFromElement(element);
      return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? instance.options.estimateSize(index);
    },
    observeElementOffset: observeLaidOutOffset,
    // Rows measure through ref callbacks during React commits. Let React batch their updates.
    useFlushSync: false,
  });
  // Render from current values. The instance stays the same when its measurements change,
  // so reading its methods in a compiled component can cache an old list height.
  return {
    virtualizer,
    virtualItems: virtualizer.getVirtualItems(),
    totalSize: virtualizer.getTotalSize(),
    measurements: virtualizer.measurementsCache,
  };
};
