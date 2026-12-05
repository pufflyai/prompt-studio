/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { X } from "lucide-react";
import { IconButton } from "../../components/icon-button";

export const closableTabItem = css({
  display: "inline-flex",
  alignItems: "center",
  flexShrink: 0,
  borderRadius: "var(--pstdio-tab-radius)",
  "&:has(> [data-selected])": { backgroundColor: "var(--ui-muted)" },
  "&:hover": { backgroundColor: "var(--pstdio-surface-hover)" },
  "&:is(:hover, :focus-within, :has(> [data-selected])) > [data-tab-close]": { visibility: "visible" },
  '& > [data-slot="tabs-tab"]': {
    paddingInlineEnd: "var(--ui-spacing)",
    backgroundColor: "transparent",
  },
});

const closeButton = css({
  visibility: "hidden",
  inlineSize: "var(--pstdio-tab-height)",
  blockSize: "var(--pstdio-tab-height)",
  padding: 0,
  border: 0,
  borderRadius: "var(--pstdio-tab-radius)",
  borderStartStartRadius: 0,
  borderEndStartRadius: 0,
  background: "transparent",
  color: "var(--ui-muted-foreground)",
  "& > svg": { inlineSize: "var(--pstdio-tab-icon-size)", blockSize: "var(--pstdio-tab-icon-size)" },
  "&:hover": { color: "var(--ui-foreground)", backgroundColor: "var(--ui-muted)" },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

export const TabCloseButton = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <IconButton data-tab-close css={closeButton} tabIndex={-1} aria-label={`Close ${title}`} onClick={onClose}>
    <X aria-hidden="true" />
  </IconButton>
);
