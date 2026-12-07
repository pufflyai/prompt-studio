import { createPopoverController } from "@ui-sdk/react/popover";
import { useRef, useState } from "react";
import { useLegacyDialogEscape } from "./legacy-dialog-escape";
import { useUiPortalContainer } from "./ui-scope";
import { useScopedOpen } from "./use-scoped-open";

/** Keep feature popovers owned by their dialog, workbench region and active view. */
export const useScopedPopover = () => {
  const container = useUiPortalContainer();
  const [controller] = useState(() => createPopoverController());
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const scope = useScopedOpen({ open, onOpenChange: (details: { open: boolean }) => setOpen(details.open) });
  useLegacyDialogEscape(Boolean(scope.open), (event) => {
    if (!contentRef.current?.checkVisibility({ visibilityProperty: true })) return false;
    const closed = controller.close({ reason: "escape-key", event });
    if (closed) event.preventDefault();
    return closed;
  });
  return {
    contentRef,
    popover: {
      controller,
      container,
      open: scope.open,
      onOpenChange: (open: boolean) => scope.onOpenChange?.({ open }),
    },
  };
};
