import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Settings2 } from "lucide-react";
import type { ReactNode } from "react";
import { useScopedPopover } from "../../utils/use-scoped-popover";
import { ScrollArea } from "../primitives/scroll-area";
import { Tooltip } from "../primitives/tooltip";

export const TimelineSettings = ({ children }: { children: ReactNode }) => {
  const { contentRef, popover } = useScopedPopover();
  return (
    <Popover {...popover}>
      <Tooltip content="Animation settings" disabled={popover.open}>
        <PopoverTrigger data-size="xs" data-variant="ghost" aria-label="Animation settings">
          <Settings2 />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        ref={contentRef}
        side="top"
        align="end"
        aria-label="Animation settings"
        className="pstdio-keyframe-settings"
      >
        <ScrollArea style={{ minHeight: 0 }}>{children}</ScrollArea>
      </PopoverContent>
    </Popover>
  );
};
