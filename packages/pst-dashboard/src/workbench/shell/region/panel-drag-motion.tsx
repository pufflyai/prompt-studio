import { useDndContext, useDndMonitor } from "@dnd-kit/core";
import { useLayoutEffect, useState } from "react";

// Move the split slot itself so its overflow clip travels with the live panel.
// Once an edge wins, the layout shows the actual docked size and orientation.
export const PanelDragMotion = () => {
  const { activeNode, active, over } = useDndContext();
  const region = active?.data.current?.panelRegion;
  const [delta, setDelta] = useState({ x: 0, y: 0 });
  useDndMonitor({
    onDragMove: (event) => {
      if (event.active.data.current?.panelRegion) setDelta(event.delta);
    },
    onDragStart: () => setDelta({ x: 0, y: 0 }),
  });
  const edge = over?.data.current?.position;
  useLayoutEffect(() => {
    if (!region || !activeNode || edge) return;
    let slot = activeNode.closest<HTMLElement>("[data-split-panel-content]")?.parentElement;
    if (region === "main") slot = activeNode.closest<HTMLElement>('[data-workbench-panel="main"]')?.parentElement;
    if (region === "activity") slot = activeNode;
    const frame = slot?.parentElement;
    if (!frame || !slot) return;
    const bounds = frame.getBoundingClientRect();
    const rect = slot.getBoundingClientRect();
    const x = Math.max(bounds.left - rect.left, Math.min(delta.x, bounds.right - rect.right));
    const y = Math.max(bounds.top - rect.top, Math.min(delta.y, bounds.bottom - rect.bottom));
    const previous = { transform: slot.style.transform, zIndex: slot.style.zIndex };
    slot.style.transform = `translate(${x}px, ${y}px)`;
    slot.style.zIndex = "1";
    return () => {
      Object.assign(slot.style, previous);
    };
  }, [activeNode, region, edge, delta]);
  return null;
};
