import type { CSSProperties } from "react";

export type TreeListGap = CSSProperties["gap"];

const namedGaps = new Set(["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl"]);

export const treeListGap = (gap: TreeListGap) => {
  if (gap === undefined || gap === "none" || gap === "0") return 0;
  if (typeof gap === "string" && namedGaps.has(gap)) return `var(--pstdio-space-${gap})`;
  // Numeric Chakra spacing values historically used half the UI spacing unit.
  if (!Number.isNaN(Number(gap))) return `calc(var(--pstdio-space-2xs) * ${gap})`;
  return gap;
};
