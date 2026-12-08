/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

const style = css({
  display: "flex",
  alignItems: "start",
  justifyContent: "start",
  gap: "var(--pstdio-space-md)",
  inlineSize: "100%",
  minInlineSize: 0,
  blockSize: "auto",
  padding: "var(--pstdio-space-md)",
  textAlign: "start",
  "&[aria-pressed=true]:not([data-disabled])": {
    background: "var(--pstdio-surface-selected)",
    color: "var(--ui-foreground)",
  },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

export const ListRowButton = (props: ComponentProps<typeof Button>) => (
  <Button data-variant="ghost" css={style} {...props} />
);
