import { useUiScope, useUiScopeViewActivity } from "@pstdio/ui";
import { createMenuController } from "@ui-sdk/react/menu";
import { type MouseEvent, useState } from "react";

export const useTabContextMenu = (disabled = false) => {
  const scope = useUiScope();
  const activity = useUiScopeViewActivity();
  const [controller] = useState(() => createMenuController());
  const [trigger, setTrigger] = useState<HTMLElement>();
  const [openRevision, setOpenRevision] = useState<number>();
  const active = !disabled && (scope?.active ?? true) && activity.active;
  const show = (element: HTMLElement) => {
    if (!active) return;
    setTrigger(element);
    void controller.open({ anchor: element, focus: "first" });
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    if (disabled) return;
    event.stopPropagation();
    show(event.currentTarget);
  };
  return {
    menu: {
      controller,
      open: active && openRevision === activity.revision,
      trigger,
      onOpenChange: (next: boolean) => {
        if (active) setOpenRevision(next ? activity.revision : undefined);
      },
    },
    show,
    onContextMenu,
  };
};
