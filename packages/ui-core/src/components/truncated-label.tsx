/** @jsxImportSource @emotion/react */
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { type ReactElement, type ReactNode, useRef } from "react";

export const TruncatedLabel = ({
  label,
  render,
  start,
  end,
  tabIndex,
}: {
  label: string;
  render: ReactElement;
  start?: ReactNode;
  end?: ReactNode;
  tabIndex?: number;
}) => {
  const text = useRef<HTMLSpanElement>(null);

  return (
    <Tooltip
      onOpenChange={(open, details) => {
        const node = text.current;
        if (open && node && node.scrollWidth <= node.clientWidth) details.cancel();
      }}
    >
      <TooltipTrigger render={render} tabIndex={tabIndex}>
        {start}
        <span ref={text} css={{ minInlineSize: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label}
        </span>
        {end}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};
