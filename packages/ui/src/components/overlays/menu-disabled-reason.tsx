import type { FocusEventHandler, ReactNode } from "react";
import { useState } from "react";
import { Tooltip } from "../primitives/tooltip";

interface MenuDisabledReasonProps {
  reason: string;
  children: ReactNode;
  onFocus?: FocusEventHandler<HTMLSpanElement>;
}

export const MenuDisabledReason = (props: MenuDisabledReasonProps) => {
  const { reason, children, onFocus } = props;
  const [open, setOpen] = useState(false);

  const handleFocus: FocusEventHandler<HTMLSpanElement> = (event) => {
    // A keyboard-opened menu can focus this icon before the SDK has tracked input. See ADR 0175.
    if (event.currentTarget.matches(":focus-visible")) setOpen(true);
    onFocus?.(event);
  };

  return (
    <Tooltip content={reason} open={open} onOpenChange={({ open }) => setOpen(open)}>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard focus reveals the disabled reason. */}
      <span role="img" tabIndex={0} data-resource-menu-help="" aria-label={reason} onFocus={handleFocus}>
        {children}
      </span>
    </Tooltip>
  );
};
