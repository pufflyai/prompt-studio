/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { IconButton } from "../../components/icon-button";
import { Panel } from "./panel";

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

export interface PageHistory {
  canGoBack: boolean;
  canGoForward: boolean;
  onHistory: (step: number) => void;
}

export const WorkbenchPageHeader = ({
  canGoBack,
  canGoForward,
  onHistory,
  children,
}: PageHistory & { children: ReactNode }) => (
  <WorkbenchToolbar bordered>
    <WorkbenchIconButton aria-label="Go back" disabled={!canGoBack} onClick={() => onHistory(-1)}>
      <ArrowLeft aria-hidden="true" />
    </WorkbenchIconButton>
    <WorkbenchIconButton aria-label="Go forward" disabled={!canGoForward} onClick={() => onHistory(1)}>
      <ArrowRight aria-hidden="true" />
    </WorkbenchIconButton>
    {children}
  </WorkbenchToolbar>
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

export const WorkbenchScrollPanel = ({
  label,
  header,
  children,
}: {
  label: string;
  header?: ReactNode;
  children: ReactNode;
}) => (
  <Panel aria-label={label} header={header}>
    <WorkbenchScroll label={label} css={{ containerType: "inline-size" }}>
      {children}
    </WorkbenchScroll>
  </Panel>
);

const documentBody = css({
  display: "grid",
  alignContent: "start",
  justifyItems: "stretch",
  gap: "var(--pstdio-space-lg)",
  maxInlineSize: "var(--pstdio-content-width)",
  marginInline: "auto",
  padding: "var(--pstdio-panel-padding)",
  "& :is(.pstdio-rich-text, .pstdio-rich-content, .pstdio-rich-toolbar)": { border: 0 },
  "& .pstdio-rich-content": { paddingInline: 0 },
  '& > [data-slot="button"]': { justifySelf: "start" },
});

export const WorkbenchDocument = ({ children, label }: { children: ReactNode; label: string }) => (
  <WorkbenchScroll label={label}>
    <div css={documentBody}>{children}</div>
  </WorkbenchScroll>
);

export const WorkbenchPageContent = ({ children }: { children: ReactNode }) => (
  <div tabIndex={-1} data-workbench-page-focus="" css={{ minBlockSize: 0 }}>
    {children}
  </div>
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

export const WorkbenchLog = ({ lines }: { lines: readonly string[] }) => (
  <pre
    aria-live="polite"
    css={{
      padding: "var(--pstdio-space-md)",
      fontFamily: "var(--pstdio-font-mono)",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
    }}
  >
    {lines.join("\n")}
  </pre>
);
