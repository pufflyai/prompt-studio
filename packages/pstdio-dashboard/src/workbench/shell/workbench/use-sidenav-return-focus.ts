import { type FocusEventHandler, useLayoutEffect, useRef } from "react";
import type { WorkbenchCore } from "../../model";

export const useSidenavReturnFocus = (workbench: WorkbenchCore, depth: number) => {
  const viewport = useRef<HTMLDivElement>(null);
  const previousDepth = useRef(depth);
  const projectRow = useRef<string | undefined>(undefined);

  const rememberFocus: FocusEventHandler<HTMLDivElement> = (event) => {
    if (depth !== 0 || !event.currentTarget.contains(event.target)) return;
    const id = event.target.closest<HTMLElement>("[data-tree-list-focus-id]")?.dataset.treeListFocusId;
    if (id) projectRow.current = id;
  };

  useLayoutEffect(() => {
    const returning = previousDepth.current > 0 && depth === 0;
    previousDepth.current = depth;
    const element = viewport.current;
    const id = projectRow.current;
    if (!returning || !element || !id || workbench.focus.getActiveRegion() !== "sidenav") return;
    const restore = () => {
      if (workbench.focus.getActiveRegion() !== "sidenav") return true;
      const active = element.ownerDocument.activeElement?.closest<HTMLElement>("[data-tree-list-focus-id]");
      if (active && element.contains(active) && active.dataset.treeListFocusId !== id) return true;
      const row = element.querySelector<HTMLElement>(`[data-tree-list-focus-id="${CSS.escape(id)}"]`);
      if (!row) return false;
      row.focus({ preventScroll: true });
      return true;
    };
    if (restore()) return;
    const observer = new MutationObserver(() => {
      if (restore()) observer.disconnect();
    });
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [depth, workbench]);

  return { viewport, rememberFocus };
};
