import type { KeyboardEvent } from "react";

interface ResizeKeyboardOptions {
  dimension: "width" | "height";
  deltaDirection: number;
  collapsed: boolean;
  collapsible: boolean;
  reopenOnDrag: boolean;
  minSize: number;
  maxSize: number;
  getSize: () => number;
  setCollapsed: (collapsed: boolean) => void;
  commitSize: (size: number) => void;
}

export const createResizeKeyDownHandler = (options: ResizeKeyboardOptions) => {
  const {
    dimension,
    deltaDirection,
    collapsed,
    collapsible,
    reopenOnDrag,
    minSize,
    maxSize,
    getSize,
    setCollapsed,
    commitSize,
  } = options;
  const negativeKey = dimension === "width" ? "ArrowLeft" : "ArrowUp";
  const positiveKey = dimension === "width" ? "ArrowRight" : "ArrowDown";
  if (collapsed) {
    const inwardKey = deltaDirection === 1 ? positiveKey : negativeKey;
    return (event: KeyboardEvent<HTMLDivElement>) => {
      if (!reopenOnDrag || maxSize === 0 || (event.key !== inwardKey && event.key !== "End")) return;
      event.preventDefault();
      setCollapsed(false);
      commitSize(getSize());
    };
  }
  return (event: KeyboardEvent<HTMLDivElement>) => {
    const size = getSize();
    if (event.key === negativeKey) {
      event.preventDefault();
      commitSize(size - 24 * deltaDirection);
    } else if (event.key === positiveKey) {
      event.preventDefault();
      commitSize(size + 24 * deltaDirection);
    } else if (event.key === "Home") {
      event.preventDefault();
      if (collapsible) setCollapsed(true);
      else commitSize(minSize);
    } else if (event.key === "End") {
      event.preventDefault();
      commitSize(maxSize);
    }
  };
};
