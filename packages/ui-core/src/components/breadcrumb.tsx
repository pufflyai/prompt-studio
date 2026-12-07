/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Ellipsis } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { muted, row } from "./layout";
import { TruncatedLabel } from "./truncated-label";

const list = css(row, {
  flexWrap: "nowrap",
  listStyle: "none",
  gap: "var(--pstdio-space-xs)",
  margin: 0,
  padding: 0,
});

const node = css(row, { minInlineSize: 0, flexWrap: "nowrap", gap: "var(--pstdio-space-xs)" });

const labelStyle = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "flex-start",
  minInlineSize: 0,
  gap: "var(--pstdio-space-xs)",
  blockSize: "var(--pstdio-control-height-compact)",
  padding: 0,
  border: 0,
  background: "transparent",
  fontWeight: "var(--pstdio-font-normal)",
  '&[aria-current="page"]': { cursor: "default" },
  "& > svg": { flex: "none", inlineSize: "var(--pstdio-icon-size)", blockSize: "var(--pstdio-icon-size)" },
});

const buttonStyle = css(labelStyle, muted, {
  "&:is(:hover, :focus-visible):not([data-disabled])": {
    background: "transparent",
    color: "var(--ui-foreground)",
  },
});

const Separator = () => (
  <span aria-hidden="true" css={muted}>
    /
  </span>
);

export interface BreadcrumbItem {
  label: string;
  icon?: ReactNode;
}

export const Breadcrumb = ({
  items,
  label,
  onNavigate,
  collapseMiddle = false,
  labelMaxWidth,
  currentRef,
}: {
  items: BreadcrumbItem[];
  label: string;
  onNavigate?: (index: number) => void;
  collapseMiddle?: boolean;
  labelMaxWidth?: string;
  currentRef?: Ref<HTMLSpanElement>;
}) => {
  const last = items.length - 1;
  const hidden = onNavigate && collapseMiddle && items.length > 3 ? items.slice(1, last) : [];
  const width = { maxInlineSize: labelMaxWidth };
  return (
    <nav aria-label={label}>
      <ol css={list}>
        {items.map(({ label: text, icon }, index) => {
          if (hidden.length && index > 1 && index < last) return null;
          if (hidden.length && index === 1) {
            return (
              <li key={index} css={node}>
                <Separator />
                <Menu>
                  <Tooltip>
                    <TooltipTrigger
                      render={<MenuTrigger css={buttonStyle} aria-label="Show hidden breadcrumb levels" />}
                    >
                      <Ellipsis data-pstdio-icon="base" aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent>{hidden.map(({ label }) => label).join(" / ")}</TooltipContent>
                  </Tooltip>
                  <MenuContent>
                    {hidden.map(({ label, icon }, hiddenIndex) => (
                      <MenuItem
                        key={hiddenIndex}
                        value={String(hiddenIndex)}
                        onSelect={() => onNavigate?.(hiddenIndex + 1)}
                      >
                        {icon} {label}
                      </MenuItem>
                    ))}
                  </MenuContent>
                </Menu>
              </li>
            );
          }
          return (
            <li key={index} css={node}>
              {index > 0 && <Separator />}
              {index === last || !onNavigate ? (
                <TruncatedLabel
                  render={
                    <span
                      ref={currentRef}
                      aria-current={index === last ? "page" : undefined}
                      css={[labelStyle, width]}
                    />
                  }
                  tabIndex={labelMaxWidth ? 0 : -1}
                  label={text}
                  start={icon}
                />
              ) : (
                <TruncatedLabel
                  render={<Button css={[buttonStyle, width]} onClick={() => onNavigate(index)} />}
                  label={text}
                  start={icon}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
