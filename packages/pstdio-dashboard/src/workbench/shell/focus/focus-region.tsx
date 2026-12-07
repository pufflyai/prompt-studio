import { type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";
import type { WorkbenchCore, WorkbenchFocusRegionId } from "../../model";
import { notifyWorkbenchEffect } from "../../model/shared/store/workbench-batch";
import { WorkbenchActionErrors } from "../notifications/action-errors";
import { useWorkbenchStore } from "../shared/use-workbench-store";

interface WorkbenchFocusRegionProps extends HTMLAttributes<HTMLElement> {
  as?: "aside" | "div" | "section" | "footer" | "nav";
  workbench: WorkbenchCore;
  region: WorkbenchFocusRegionId;
  children: ReactNode;
}

const focusRegion = (
  element: HTMLElement | null,
  region: WorkbenchFocusRegionId,
  activeRegion: WorkbenchFocusRegionId | undefined,
  keyboardActive: boolean,
) => {
  if (!element || activeRegion !== region || keyboardActive) return;
  const panel = element.closest("[data-workbench-panel]") ?? element;
  if (panel.contains(document.activeElement)) return;
  element.focus({ preventScroll: true });
};

export const WorkbenchFocusRegion = (props: WorkbenchFocusRegionProps) => {
  const { workbench, region, children, as: Region = "div", style, ...attributes } = props;
  const keyboardActive = useWorkbenchStore(workbench.keyboard.store, (state) => state.active);
  const activeRegion = useWorkbenchStore(workbench.focus.store, (state) => state.activeRegion);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const owner = {};
    const subscription = workbench.focus.onDidChange(() => {
      // Let store listeners settle redirects before focusing the still-mounted region.
      // This runs before React replaces its content and avoids measuring the new layout.
      notifyWorkbenchEffect(owner, () => {
        if (!active || !workbench.activation.isActive()) return;
        focusRegion(ref.current, region, workbench.focus.getActiveRegion(), workbench.keyboard.store.getState().active);
      });
    });
    return () => {
      active = false;
      subscription.dispose();
    };
  }, [workbench, region]);

  useEffect(() => {
    focusRegion(ref.current, region, activeRegion, keyboardActive);
  }, [activeRegion, region, keyboardActive]);

  return (
    <Region
      ref={ref}
      tabIndex={-1}
      data-workbench-focus-region={region}
      style={{ outline: "none", position: "relative", ...style }}
      onFocusCapture={(event) => {
        if (event.currentTarget.contains(event.target)) workbench.focus.setActiveRegion(region);
      }}
      {...attributes}
    >
      <WorkbenchActionErrors workbench={workbench} target={`region:${region}`} />
      {children}
    </Region>
  );
};
