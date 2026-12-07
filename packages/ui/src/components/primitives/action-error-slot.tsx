import type { ReactNode } from "react";
import "./action-error-slot.css";

interface ActionErrorSlotProps {
  children: ReactNode;
  edge?: "top" | "bottom" | "above" | "below";
}

/** Anchors feedback to a positioned owner without changing the owner's layout. */
export const ActionErrorSlot = ({ children, edge = "bottom" }: ActionErrorSlotProps) => (
  <div className="pstdio-action-error-slot" data-edge={edge}>
    {children}
  </div>
);
