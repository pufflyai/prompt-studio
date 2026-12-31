import { type RefObject, useEffect } from "react";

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
      lift = Math.max(left, right) < 240 ? Math.max(depth, 0) : 0;
      if (panel.style.getPropertyValue("--floating-lift") !== `${-lift}px`)
        panel.style.setProperty("--floating-lift", `${-lift}px`);
      const overlap = depth > 0 && !lift;
      frame.style.setProperty("--floating-left", overlap && left < right ? `${box.width + left}px` : "0px");
      frame.style.setProperty("--floating-right", overlap && left >= right ? `${box.width + right}px` : "0px");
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
      frame.style.removeProperty("--floating-left");
      frame.style.removeProperty("--floating-right");
    };
  }, [visible, frameRef, panel]);
};
