import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Pane } from "./workbench-model";

export const useMovedTabFocus = (root: RefObject<HTMLElement | null>) => {
  const focusTab = useRef<{ id: string; pane: Pane }>(null);
  useLayoutEffect(() => {
    const focus = focusTab.current;
    if (!focus) return;
    focusTab.current = null;
    const pane = root.current?.querySelector(`[data-workbench-pane="${focus.pane}"]`);
    const target =
      pane?.querySelector<HTMLElement>(`[data-tab-value="${CSS.escape(focus.id)}"]`) ??
      pane?.querySelector<HTMLElement>("[data-workbench-page-focus]");
    target?.focus({ preventScroll: true });
  });

  return focusTab;
};
