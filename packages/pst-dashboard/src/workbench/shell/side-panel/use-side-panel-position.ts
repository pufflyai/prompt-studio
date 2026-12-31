import { floatingPanelGeometry, glideFrom } from "@pstdio/ui";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { sidePanelPreferences } from "../../model/controllers/side-panel/side-panel-preferences";
import { runUserAction } from "../../model/shared/run-user-action";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const sidePanelAlignments = ["left", "center", "right"] as const;
type Alignment = (typeof sidePanelAlignments)[number];
const alignmentAt = (x: number, width: number) =>
  sidePanelAlignments[Math.min(2, Math.max(0, Math.floor(x / (width / 3))))]!;
const margins = {
  left: { marginLeft: "0", marginRight: "auto" },
  center: { marginLeft: "auto", marginRight: "auto" },
  right: { marginLeft: "auto", marginRight: "0" },
};

export const useSidePanelPosition = (workbench: WorkbenchCore, inset = `${floatingPanelGeometry.inset}px`) => {
  const { t: translate } = useWorkbenchTranslation();
  const alignment = useWorkbenchStore(
    workbench.preferences.store,
    () => workbench.preferences.getValue(sidePanelPreferences.alignment) as Alignment,
  );
  const [preview, setPreview] = useState<{ alignment: Alignment; offset: number; drop?: Alignment }>();
  const drag = useRef<{
    x: number;
    width: number;
    moved: boolean;
    offset: number;
    target: HTMLElement;
    pointerId: number;
  } | null>(null);
  const suppressClick = useRef(false);
  // The panel is already under the pointer. Let it slide to its resting place.
  const settle = (header: HTMLElement) => {
    const panel = header.closest('[data-workbench-panel="side"]');
    if (!panel) return;
    const from = panel.getBoundingClientRect();
    requestAnimationFrame(() => glideFrom(panel, from));
  };
  const cancelDrag = () => {
    const current = drag.current;
    drag.current = null;
    if (current?.moved) settle(current.target);
    if (current?.moved) suppressClick.current = true;
    if (current?.target.hasPointerCapture(current.pointerId)) current.target.releasePointerCapture(current.pointerId);
    setPreview(undefined);
  };
  const save = (value: Alignment) =>
    runUserAction(workbench, translate("moveSidePanel"), () =>
      workbench.preferences.setValue(sidePanelPreferences.alignment, value, { scope: "user" }),
    );
  const shownAlignment = preview?.alignment ?? alignment;
  return {
    alignment: shownAlignment,
    dropAlignment: preview?.drop,
    cancelDrag,
    frameProps: {
      left: inset,
      right: inset,
      ...margins[shownAlignment],
      style: { translate: `${preview?.offset ?? 0}px var(--floating-lift, 0px)` },
    },
    actions: sidePanelAlignments.map((value) => ({
      key: value,
      label: translate({ left: "statusAlignLeft", center: "statusAlignCenter", right: "statusAlignRight" }[value]),
      isSelected: alignment === value,
      onClick: () => save(value),
    })),
    dragProps: {
      cursor: preview?.drop ? "grabbing" : "grab",
      touchAction: "pan-y",
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || event.pointerType === "touch") return;
        suppressClick.current = false;
        drag.current = {
          x: event.clientX,
          width: event.currentTarget.ownerDocument.documentElement.clientWidth,
          moved: false,
          offset: 0,
          target: event.currentTarget,
          pointerId: event.pointerId,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const current = drag.current;
        if (!current || (!current.moved && Math.abs(event.clientX - current.x) < 6)) return;
        current.moved = true;
        current.offset = event.clientX - current.x;
        setPreview({ alignment, offset: current.offset, drop: alignmentAt(event.clientX, current.width) });
      },
      onPointerUp: () => {
        const current = drag.current;
        drag.current = null;
        if (!current?.moved) return;
        suppressClick.current = true;
        settle(current.target);
        const next = alignmentAt(current.x + current.offset, current.width);
        const accepted = { alignment: next, offset: 0 };
        setPreview(accepted);
        void save(next).finally(() => setPreview((value) => (value === accepted ? undefined : value)));
      },
      onPointerCancel: cancelDrag,
      onLostPointerCapture: () => {
        if (drag.current) cancelDrag();
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape" && drag.current) {
          event.preventDefault();
          event.stopPropagation();
          cancelDrag();
          return;
        }
        if (event.target !== event.currentTarget) return;
        if (!event.altKey || !event.shiftKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) return;
        const next = sidePanelAlignments[sidePanelAlignments.indexOf(alignment) + (event.key === "ArrowLeft" ? -1 : 1)];
        if (next) void save(next);
      },
    },
    consumeClick: () => {
      const suppressed = suppressClick.current;
      suppressClick.current = false;
      return suppressed;
    },
  };
};
