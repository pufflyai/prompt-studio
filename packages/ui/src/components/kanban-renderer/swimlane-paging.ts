import { type HTMLAttributes, useRef } from "react";

type ScrollPosition = Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">;

const remaining = (element: ScrollPosition) => element.scrollHeight - element.scrollTop - element.clientHeight;
export const nearPageEnd = (element: ScrollPosition) => element.scrollTop > 0 && remaining(element) < 64;

// The board and tall cells can scroll independently. Only user navigation should
// advance the shared cursor. A sentinel below short lanes may stay visible forever.
export const useSwimlanePaging = (load?: () => void) => {
  const positions = useRef(new WeakMap<HTMLElement, number>());
  const touch = useRef<{ x: number; y: number } | undefined>(undefined);
  const handlers: Pick<
    HTMLAttributes<HTMLDivElement>,
    "onScrollCapture" | "onWheelCapture" | "onKeyDownCapture" | "onTouchStartCapture" | "onTouchEndCapture"
  > = {
    onScrollCapture(event) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const previous = positions.current.get(target) ?? 0;
      positions.current.set(target, target.scrollTop);
      if (
        target.scrollTop > previous &&
        (target === event.currentTarget || target.hasAttribute("data-board-column-viewport")) &&
        nearPageEnd(target)
      )
        load?.();
    },
    // Even when all the loaded cards fit, the user can continue down the board.
    onTouchStartCapture(event) {
      const start = event.touches[0];
      touch.current = event.touches.length === 1 ? { x: start.clientX, y: start.clientY } : undefined;
    },
    onTouchEndCapture(event) {
      const start = touch.current;
      touch.current = undefined;
      const end = event.changedTouches[0];
      if (!start || !end || !(event.target instanceof Element)) return;
      const cell = event.target.closest<HTMLElement>("[data-board-column-viewport]");
      if (remaining(event.currentTarget) > 1 || (cell && remaining(cell) > 1)) return;
      if (start.y - end.clientY > Math.max(24, Math.abs(start.x - end.clientX))) load?.();
    },
    onWheelCapture(event) {
      if (event.deltaY <= Math.abs(event.deltaX) || !(event.target instanceof Element)) return;
      const cell = event.target.closest<HTMLElement>("[data-board-column-viewport]");
      if (cell && cell.scrollTop > 0 && remaining(cell) <= 1) load?.();
      else if (remaining(event.currentTarget) <= 1 && (!cell || remaining(cell) <= 1)) load?.();
    },
    onKeyDownCapture(event) {
      if (event.key !== "PageDown" && event.key !== "End" && event.key !== "ArrowDown") return;
      if (!(event.target instanceof Element)) return;
      const cell = event.target.closest<HTMLElement>("[data-board-column-viewport]");
      if (remaining(cell ?? event.currentTarget) <= 1) load?.();
    },
  };
  return load ? handlers : {};
};
