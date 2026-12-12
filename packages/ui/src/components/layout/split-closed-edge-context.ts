import { createContext } from "react";
import type { ResizableSplitSide } from "@/components/layout/resizable-split-layout.geometry";

// Closed dividers take no space, so nested splits closed on the same edge would share
// one hit strip. Each enclosing closed divider shifts the next one inward by a strip.
export const SplitClosedEdgeContext = createContext<Record<ResizableSplitSide, number>>({
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
});
