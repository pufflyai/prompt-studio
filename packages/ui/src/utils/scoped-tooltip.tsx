import { Tooltip, useTooltipContext } from "@chakra-ui/react";
import { createContext, type RefObject, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { usePortalPositioning } from "./portal-container";
import { useUiScopeViewActivity } from "./ui-scope";
import { useScopedOpen } from "./use-scoped-open";

export const TooltipPresence = createContext(false);
const TooltipHoverReset = (props: { disabled: boolean }) => {
  const { disabled } = props;
  const api = useTooltipContext();
  const activity = useUiScopeViewActivity();
  const previousRevision = useRef(activity.revision);
  const lastEnabledLeave = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => {
    if (!disabled) lastEnabledLeave.current = api.getTriggerProps().onPointerLeave as (() => void) | undefined;
  }, [api, disabled]);

  useLayoutEffect(() => {
    // Zag ignores leave while disabled; its current callback does not use an event.
    // See documentation/adrs/0088-temporary-tooltip-hover-reset.md.
    if (disabled) lastEnabledLeave.current?.();
  }, [disabled]);

  useEffect(() => {
    // Zag queues machine restart in its layout effect; resetting earlier drops the leave event.
    if (previousRevision.current !== activity.revision) lastEnabledLeave.current?.();
    previousRevision.current = activity.revision;
  }, [activity.revision]);

  return null;
};

/** Keep a panel's tooltips aligned with their trigger but outside the panel. */
export const TooltipPanel = createContext<RefObject<HTMLElement | null> | null>(null);

const TooltipRoot = (props: Tooltip.RootProps) => {
  const panel = useContext(TooltipPanel);
  const positioning = usePortalPositioning(props.positioning);
  const besidePanel: Tooltip.RootProps["positioning"] = panel
    ? {
        ...positioning,
        placement: "right",
        getAnchorRect(anchor) {
          const bounds = panel.current?.getBoundingClientRect();
          const trigger = anchor?.getBoundingClientRect();
          if (!bounds || !trigger) return null;
          return { x: bounds.left, width: bounds.width, y: trigger.top, height: trigger.height };
        },
      }
    : positioning;
  return (
    <TooltipPresence value={true}>
      <Tooltip.Root {...useScopedOpen(props)} positioning={besidePanel}>
        <TooltipHoverReset disabled={props.disabled ?? false} />
        {props.children}
      </Tooltip.Root>
    </TooltipPresence>
  );
};
export const ScopedTooltip: typeof Tooltip = { ...Tooltip, Root: TooltipRoot };
