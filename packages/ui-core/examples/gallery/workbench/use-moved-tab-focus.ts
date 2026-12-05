import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Pane } from "./workbench-model";

export const useMovedTabFocus = (root: RefObject<HTMLElement | null>) => {
  const focusTab = useRef<{ id: string; pane: Pane }>(null);
  useLayoutEffect(() => {
    const focus = focusTab.current;
    if (!focus) return;
    focusTab.current = null;
    root.current
      ?.querySelector<HTMLElement>(`[data-workbench-pane="${focus.pane}"] [data-tab-value="${CSS.escape(focus.id)}"]`)
      ?.focus({ preventScroll: true });
  });

  return focusTab;
};
