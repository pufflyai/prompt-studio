import { floatingPanelGeometry } from "@pstdio/ui";
import { type RefObject, useEffect } from "react";

// The position observer also sees our CSS variables. Skip unchanged writes.
const setLength = (element: HTMLElement, property: string, value: number) => {
  const size = `${value}px`;
  if (element.style.getPropertyValue(property) !== size) element.style.setProperty(property, size);
};

type PanelRef = RefObject<HTMLDivElement | null>;
export const useStatusClearance = (visible: boolean, panel: HTMLDivElement | null, frameRef?: PanelRef) => {
  // Keep the status controls beside the panel while it occupies the bottom edge.
  useEffect(() => {
    const frame = frameRef?.current;
    if (!visible || !panel || !frame) return;
    const status = frame.querySelector<HTMLElement>('[data-workbench-region="status"]');
    if (!status) return;
    let lift = 0;
    const measure = () => {
      const box = panel.getBoundingClientRect();
      const bounds = frame.getBoundingClientRect();
      const left = box.left - bounds.left;
      const right = bounds.right - box.right;
      const footer = status.getBoundingClientRect();
      const depth = footer.height ? box.bottom + lift - footer.top : 0;
      // When neither side can fit the controls, clear just the overlapping strip.
      const narrow = Math.max(left, right) < 240;
      const reserve = narrow ? Math.max(0, footer.height - floatingPanelGeometry.inset) : 0;
      setLength(panel, "--floating-reserve", reserve);
      lift = narrow ? Math.max(depth, 0) : 0;
      setLength(panel, "--floating-lift", -lift);
      const overlap = depth > 0 && !lift;
      setLength(frame, "--floating-left", overlap && left < right ? box.width + left : 0);
      setLength(frame, "--floating-right", overlap && left >= right ? box.width + right : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(frame);
    observer.observe(status);
    const positionObserver = new MutationObserver(measure);
    positionObserver.observe(panel, { attributes: true, attributeFilter: ["style", "class"] });
    panel.addEventListener("transitionend", measure);
    measure();
    return () => {
      observer.disconnect();
      positionObserver.disconnect();
      panel.removeEventListener("transitionend", measure);
      panel.style.removeProperty("--floating-lift");
      panel.style.removeProperty("--floating-reserve");
      frame.style.removeProperty("--floating-left");
      frame.style.removeProperty("--floating-right");
    };
  }, [visible, frameRef, panel]);
};
