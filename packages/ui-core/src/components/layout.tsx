/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { ComponentProps, ReactNode } from "react";

export const row = css({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "var(--pstdio-space-md)",
});

export const stack = css({
  display: "grid",
  alignContent: "start",
  gap: "var(--pstdio-space-lg)",
});

export const muted = css({ color: "var(--ui-muted-foreground)" });
export const shortcutButton = css({
  justifyContent: "space-between",
  columnGap: "var(--pstdio-space-lg)",
  '& > :is(kbd, [data-slot="dialog-shortcut"])': {
    marginInlineStart: "auto",
    padding: 0,
    border: 0,
    background: "transparent",
    color: "inherit",
    opacity: 0.8,
    textAlign: "end",
  },
});

export const well = css({
  display: "grid",
  gap: "var(--pstdio-space-md)",
  padding: "var(--pstdio-panel-padding)",
  border: "var(--pstdio-border-width) solid var(--ui-border)",
  borderRadius: "var(--ui-radius)",
});

const chip = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "var(--ui-spacing)",
  width: "fit-content",
  minInlineSize: 0,
  maxInlineSize: "100%",
  overflowWrap: "anywhere",
  padding: "0 var(--pstdio-space-sm)",
  border: "var(--pstdio-border-width) solid var(--ui-border)",
  fontSize: "var(--pstdio-font-small)",
  backgroundColor: "var(--ui-muted)",
  color: "var(--ui-foreground)",
  "& svg": { width: "var(--pstdio-icon-inline)", height: "var(--pstdio-icon-inline)", flex: "none" },
});

const chipTones = {
  neutral: css({}),
  primary: css({ borderColor: "var(--ui-primary)", color: "var(--ui-primary)", backgroundColor: "transparent" }),
  error: css({ borderColor: "var(--ui-destructive)", color: "var(--ui-destructive)", backgroundColor: "transparent" }),
  solid: css({ backgroundColor: "var(--ui-primary)", color: "var(--ui-primary-foreground)" }),
  outline: css({ backgroundColor: "transparent" }),
};

const chipShapes = {
  rounded: css({ borderRadius: "var(--ui-radius)" }),
  square: css({}),
  pill: css({ borderRadius: "var(--pstdio-radius-pill)" }),
  circle: css({
    inlineSize: "var(--pstdio-control-height-xs)",
    blockSize: "var(--pstdio-control-height-xs)",
    padding: 0,
    borderRadius: "var(--pstdio-radius-full)",
    justifyContent: "center",
  }),
};

export const Badge = ({
  children,
  tone = "neutral",
  shape = "rounded",
  ...props
}: ComponentProps<"span"> & {
  tone?: keyof typeof chipTones;
  shape?: keyof typeof chipShapes;
}) => (
  <span data-slot="badge" css={[chip, chipTones[tone], chipShapes[shape]]} {...props}>
    {children}
  </span>
);

export const Disclosure = ({
  title,
  children,
  defaultOpen,
  action,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  action?: ReactNode;
}) => (
  <Collapsible defaultOpen={defaultOpen}>
    <div css={row}>
      <CollapsibleTrigger css={{ flex: 1, textAlign: "start", minInlineSize: 0 }}>{title}</CollapsibleTrigger>
      {action}
    </div>
    <CollapsiblePanel css={{ paddingBlockStart: "var(--ui-spacing)" }}>{children}</CollapsiblePanel>
  </Collapsible>
);

export const Panel = (props: ComponentProps<"section">) => <section css={well} {...props} />;
