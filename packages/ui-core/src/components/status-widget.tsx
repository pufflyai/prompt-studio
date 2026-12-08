/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { row, stack } from "./layout";

export const statusItem = css({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  gap: "var(--pstdio-space-xs)",
  blockSize: "var(--pstdio-control-height-sm)",
  marginBlock: "var(--pstdio-space-2xs)",
  paddingInline: "var(--pstdio-space-md)",
  border: 0,
  borderRadius: "var(--ui-radius)",
  backgroundColor: "transparent",
  color: "var(--ui-muted-foreground)",
  fontFamily: "var(--pstdio-font-navigation)",
  fontSize: "var(--pstdio-font-caption)",
  lineHeight: 1.5,
  whiteSpace: "nowrap",
  "& > svg": { inlineSize: "var(--pstdio-icon-size)", blockSize: "var(--pstdio-icon-size)" },
});

const widgetTrigger = css({
  "&:hover": { backgroundColor: "var(--pstdio-surface-hover)", color: "var(--ui-foreground)" },
  "&[data-open], &:focus-visible": { backgroundColor: "var(--ui-muted)", color: "var(--ui-foreground)" },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

export interface StatusWidgetProps {
  label: string;
  value: string;
  icon: LucideIcon;
  description: string;
  tone: "info" | "success" | "warning";
  graph?: ReactNode;
  keyShortcuts?: string;
  children?: ReactNode;
}

export const StatusWidget = ({
  label,
  value,
  icon: Icon,
  description,
  tone,
  graph,
  children,
  keyShortcuts,
}: StatusWidgetProps) => (
  <Popover>
    <PopoverTrigger
      css={[statusItem, widgetTrigger]}
      aria-label={`${label}: ${value}`}
      aria-keyshortcuts={keyShortcuts}
    >
      <Icon aria-hidden="true" css={{ color: `var(--pstdio-fg-${tone})` }} />
      {graph}
      <span>{value}</span>
    </PopoverTrigger>
    <PopoverContent side="top" align="start" css={stack}>
      <PopoverTitle>{label}</PopoverTitle>
      <PopoverDescription>{description}</PopoverDescription>
      <div css={row}>
        {children}
        <PopoverClose>Close</PopoverClose>
      </div>
    </PopoverContent>
  </Popover>
);
