/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { ComponentProps, ReactNode } from "react";
import { IconButton } from "../../components/icon-button";

const border = "var(--pstdio-border-width) solid var(--pstdio-border-subtle)";

const shell = css({
  display: "grid",
  gridTemplateRows: "minmax(0, 1fr)",
  boxSizing: "border-box",
  inlineSize: "100%",
  blockSize: "100dvh",
  padding: "var(--pstdio-space-xs) var(--pstdio-space-xs) 0",
  overflow: "hidden",
  backgroundColor: "var(--pstdio-editor-background)",
  fontSize: "var(--pstdio-font-small)",
  "& [data-side-panel-bubble]": { background: "var(--ui-background)", color: "var(--ui-foreground)" },
  "& :is(h1, h2, p, pre)": { margin: 0 },
});

export const WorkbenchViewport = (props: ComponentProps<"main">) => <main css={shell} {...props} />;

const toolbar = css({
  display: "flex",
  alignItems: "center",
  boxSizing: "border-box",
  minInlineSize: 0,
  gap: "var(--pstdio-space-xs)",
  paddingInline: "var(--pstdio-space-md)",
  blockSize: "var(--pstdio-row-height)",
  "& > svg": { inlineSize: "var(--pstdio-icon-size)", blockSize: "var(--pstdio-icon-size)", flex: "none" },
  '& [data-slot="avatar"]': {
    inlineSize: "var(--pstdio-control-height-xs)",
    blockSize: "var(--pstdio-control-height-xs)",
  },
  "& > [data-slot=breadcrumb]": { minInlineSize: 0, overflow: "hidden" },
  '& > [data-slot="input"]': { flex: 1, minInlineSize: 0 },
});

export const WorkbenchToolbar = ({ bordered = false, ...props }: ComponentProps<"header"> & { bordered?: boolean }) => (
  <header css={[toolbar, bordered && { borderBlockEnd: border }]} {...props} />
);

export const WorkbenchFooter = (props: ComponentProps<"footer">) => (
  <footer css={[toolbar, { borderBlockStart: border }]} {...props} />
);

export const WorkbenchStatusBar = (props: ComponentProps<"footer">) => (
  <footer
    css={[
      toolbar,
      {
        blockSize: "var(--pstdio-control-height)",
        fontFamily: "var(--pstdio-font-navigation)",
        color: "var(--ui-muted-foreground)",
      },
    ]}
    {...props}
  />
);

export const ToolbarSpacer = () => <div css={{ flex: 1, minInlineSize: 0 }} aria-hidden="true" />;

export const WorkbenchIconButton = (props: ComponentProps<typeof IconButton>) => (
  <IconButton data-size="xs" className="pstdio-action-quiet" {...props} />
);

const scroll = css({
  display: "grid",
  minBlockSize: 0,
  minInlineSize: 0,
  blockSize: "100%",
  border: 0,
  borderRadius: 0,
  '& > [data-slot="scroll-area-viewport"]': { blockSize: "100%", minBlockSize: 0 },
});

export const WorkbenchScroll = ({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) => (
  <ScrollArea css={scroll} className={className}>
    <ScrollAreaViewport aria-label={label}>
      <ScrollAreaContent css={{ padding: 0 }}>{children}</ScrollAreaContent>
    </ScrollAreaViewport>
    <ScrollAreaScrollbar>
      <ScrollAreaThumb />
    </ScrollAreaScrollbar>
  </ScrollArea>
);

export const WorkbenchBody = ({
  label,
  header,
  footer,
  children,
}: {
  label?: string;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <section
    aria-label={label}
    css={{
      display: "grid",
      gridTemplateRows: `${header ? "auto " : ""}minmax(0, 1fr)${footer ? " auto" : ""}`,
      minInlineSize: 0,
      minBlockSize: 0,
      blockSize: "100%",
      overflow: "hidden",
    }}
  >
    {header}
    {children}
    {footer}
  </section>
);
