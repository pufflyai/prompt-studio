import type { DialogOpenChangeDetails } from "@ui-sdk/react/dialog";
import type { WorkbenchCore, WorkbenchWidgetPlacement } from "../../model";
import { settingsLeaveGuard } from "../settings/settings-leave-guard";

interface OverlayCloseInput {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  open: boolean;
  onExit: (placement: WorkbenchWidgetPlacement) => void;
}

export const createOverlayCloseHandler = (input: OverlayCloseInput) => {
  const { workbench, placement, open, onExit } = input;
  const isCurrent =
    workbench.overlays.captureInvocation(placement.widgetId) ??
    (() => workbench.layout.getLayout().regions.overlay.widgets.includes(placement));
  return async (details: { open: boolean }) => {
    if (details.open || !open || placement.closable !== true || !isCurrent()) return;
    if (placement.viewId === "workbench.settings" && !(await settingsLeaveGuard(workbench).request())) return;
    if (!isCurrent()) return;
    onExit(placement);
    if (isCurrent()) workbench.layout.closePanel(placement.widgetId);
  };
};

/** The workbench placement, including its async leave guard, owns when a modal closes. */
export const requestOverlayDismissal = (
  details: DialogOpenChangeDetails,
  closable: boolean,
  closeOnEscape: boolean,
  dismiss: (state: { open: boolean }) => Promise<void>,
) => {
  details.cancel();
  if (!closable || details.reason === "parent-close") return;
  if (!closeOnEscape && (details.reason === "escape-key" || details.reason === "back")) return;
  // Legacy dropdowns may still own focus while their exit animation finishes.
  const target = details.event?.target;
  if (
    target instanceof Element &&
    target.closest(
      ':is([data-scope="menu"], [data-scope="popover"], [data-scope="dialog"])[data-part="content"][data-state="open"]',
    )
  )
    return;
  void dismiss({ open: false });
};
