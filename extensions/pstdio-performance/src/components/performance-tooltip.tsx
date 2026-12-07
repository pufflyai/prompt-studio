import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { ReactElement } from "react";

export const PerformanceTooltip = ({ content, children }: { content: string; children: ReactElement }) =>
  content ? (
    <Tooltip type="description">
      <TooltipTrigger render={children} />
      <TooltipContent>{content}</TooltipContent>
    </Tooltip>
  ) : (
    children
  );
