import { type Active, useDndContext, useDndMonitor } from "@dnd-kit/core";
import { glideFrom } from "@pstdio/ui";
import { useLayoutEffect, useRef, useState } from "react";

import { PANEL_LIFT_DISTANCE } from "./panel-drop-collision";

interface Delta {
  x: number;
  y: number;
}

function panelSlot(region: string, node: HTMLElement) {
  if (region === "activity") return node;
  if (region === "main") return node.closest<HTMLElement>('[data-workbench-panel="main"]')?.parentElement;
  return node.closest<HTMLElement>("[data-split-panel-content]")?.parentElement;
}

// Keep live views mounted. Only the lifted slot leaves the flex layout, so the
// remaining pane fills the split without changing the saved divider position.
function liftPanel(slot: HTMLElement, frame: HTMLElement, region: string) {
  const bounds = frame.getBoundingClientRect();
  const rect = slot.getBoundingClientRect();
  const restore: (() => void)[] = [];
  const apply = (element: HTMLElement, styles: Partial<CSSStyleDeclaration>) => {
    const previous = Object.fromEntries(
      Object.keys(styles).map((key) => [key, element.style[key as keyof CSSStyleDeclaration]]),
    );
    restore.push(() => {
      Object.assign(element.style, previous);
    });
    Object.assign(element.style, styles);
  };
  if (getComputedStyle(frame).position === "static") apply(frame, { position: "relative" });
  if (region !== "activity") {
    // The split keeps its divider between the two panels for either orientation.
    const divider = frame.children[1];
    if (divider instanceof HTMLElement && divider !== slot) apply(divider, { display: "none" });
    for (const sibling of frame.children) {
      if (!(sibling instanceof HTMLElement) || sibling === slot || sibling === divider) continue;
      // Contain sticky headers (including Kanban) below the lifted slot.
      apply(sibling, { isolation: "isolate", flexGrow: "1" });
      const inner = sibling.querySelector<HTMLElement>(":scope > [data-split-panel-content]");
      if (inner) apply(inner, { width: "100%", height: "100%" });
    }
  }
  apply(slot, {
    position: "absolute",
    left: `${rect.left - bounds.left}px`,
    top: `${rect.top - bounds.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    transform: "none",
    zIndex: "var(--chakra-z-index-docked, 10)",
  });
  return {
    move(delta: Delta) {
      const x = Math.max(bounds.left - rect.left, Math.min(delta.x, bounds.right - rect.right));
      const y = Math.max(bounds.top - rect.top, Math.min(delta.y, bounds.bottom - rect.bottom));
      slot.style.transform = `translate(${x}px, ${y}px)`;
    },
    reset() {
      for (const undo of restore.reverse()) undo();
    },
  };
}

export const PanelDragMotion = () => {
  const { activeNode, active, over } = useDndContext();
  const region = active?.data.current?.panelRegion;
  const [detached, setDetached] = useState(false);
  const delta = useRef({ x: 0, y: 0 });
  const lifted = useRef<ReturnType<typeof liftPanel> | undefined>(undefined);
  // Where the panel was last drawn, so it glides between the pointer and an edge.
  const drawn = useRef<DOMRect | undefined>(undefined);
  const settle = (dragged: Active) => {
    setDetached(false);
    const panel = dragged.data.current?.panelRegion;
    const from = panel && activeNode && panelSlot(panel, activeNode)?.getBoundingClientRect();
    drawn.current = undefined;
    if (!from) return;
    requestAnimationFrame(() => {
      const handle = document.querySelector<HTMLElement>(`[data-workbench-panel-drag="${panel}"]`);
      const slot = handle && panelSlot(panel, handle);
      if (slot) glideFrom(slot, from);
    });
  };
  useDndMonitor({
    onDragMove: (event) => {
      if (!event.active.data.current?.panelRegion) return;
      delta.current = event.delta;
      if (!detached && Math.hypot(event.delta.x, event.delta.y) >= PANEL_LIFT_DISTANCE) setDetached(true);
      lifted.current?.move(event.delta);
    },
    onDragCancel: ({ active }) => settle(active),
    onDragEnd: ({ active }) => settle(active),
    onDragStart: () => {
      delta.current = { x: 0, y: 0 };
    },
  });
  const edge = over?.data.current?.position;
  useLayoutEffect(() => {
    if (!region || !activeNode) return;
    const slot = panelSlot(region, activeNode);
    const frame = slot?.parentElement;
    if (!frame || !slot) return;
    if (edge) {
      // The arrangement already puts the live view at the destination.
      slot.dataset.panelPreview = "";
      if (drawn.current) glideFrom(slot, drawn.current);
      return () => {
        drawn.current = slot.getBoundingClientRect();
        delete slot.dataset.panelPreview;
      };
    }
    if (!detached) return;
    const panel = liftPanel(slot, frame, region);
    lifted.current = panel;
    panel.move(delta.current);
    if (drawn.current) glideFrom(slot, drawn.current);
    return () => {
      drawn.current = slot.getBoundingClientRect();
      lifted.current = undefined;
      panel.reset();
    };
  }, [activeNode, region, edge, detached]);
  return null;
};
