/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { ArrowLeft, Search } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Panel } from "./panel";
import { WorkbenchScroll } from "./surfaces";

const layout = css({
  display: "grid",
  gridTemplateRows: "auto minmax(0, 1fr) auto",
  rowGap: "var(--pstdio-space-xs)",
  minBlockSize: 0,
  padding: "var(--pstdio-space-md)",
  "&:has([data-navigation-dragging]) :is([data-navigation-section], [data-navigation-value] > [data-slot=tree-label])":
    {
      cursor: "grabbing",
    },
  '& :is(header, footer) > [role="tree"]': { minBlockSize: "var(--pstdio-row-height)" },
  "& [data-navigation-command]": {
    inlineSize: "calc(100% - 2 * var(--pstdio-space-xs))",
    blockSize: "var(--pstdio-tree-row-height)",
    marginInline: "var(--pstdio-space-xs)",
    justifyContent: "flex-start",
    gap: "var(--pstdio-space-sm)",
    paddingInline: "var(--pstdio-space-md)",
    border: 0,
    boxShadow: "none",
    color: "var(--ui-muted-foreground)",
    fontWeight: "var(--pstdio-font-normal)",
    fontSize: "var(--pstdio-font-small)",
    cursor: "pointer",
    "& > svg": { inlineSize: "var(--pstdio-icon-size)", blockSize: "var(--pstdio-icon-size)" },
    "&:hover": { background: "var(--pstdio-surface-hover)", color: "var(--ui-foreground)" },
  },
});

const viewport = css({
  minBlockSize: 0,
  overflow: "clip",
  "--pstdio-nav-depth": 0,
  '&[data-subnavigation="active"]': { "--pstdio-nav-depth": 1 },
});

interface Props {
  label: string;
  searchLabel: string;
  backLabel: string;
  detailLabel: string;
  returnTo: string;
  detailOpen: boolean;
  onSearch: () => void;
  onBack: () => void;
  header?: ReactNode;
  primary: ReactNode;
  detail: ReactNode;
  footer?: ReactNode;
}

export const WorkbenchNavigation = ({
  label,
  searchLabel,
  backLabel,
  detailLabel,
  returnTo,
  detailOpen,
  onSearch,
  onBack,
  header,
  primary,
  detail,
  footer,
}: Props) => {
  const navigationRoot = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (detailOpen) {
      // Only move focus from navigation, leaving editor and tab activation alone.
      const document = navigationRoot.current?.ownerDocument;
      const focus = document?.activeElement;
      if (focus === document?.body || navigationRoot.current?.contains(focus ?? null))
        back.current?.focus({ preventScroll: true });
    } else if (returning.current) {
      returning.current = false;
      navigationRoot.current
        ?.querySelector<HTMLElement>(`[data-navigation-value="${CSS.escape(returnTo)}"]`)
        ?.focus({ preventScroll: true });
    }
  }, [detailOpen, returnTo]);
  const returnToPrimary = () => {
    returning.current = true;
    onBack();
  };
  return (
    <Panel navigation aria-label={label}>
      <div ref={navigationRoot} css={layout}>
        <header
          data-panel-handle=""
          data-navigation-section="header"
          css={{
            marginBlockStart: "calc(-1 * var(--pstdio-space-md))",
            paddingBlockStart: "var(--pstdio-space-md)",
            marginBlockEnd: "var(--pstdio-space-md)",
          }}
        >
          <Button data-navigation-command="" data-variant="ghost" onClick={onSearch}>
            <Search aria-hidden="true" />
            {searchLabel}
          </Button>
          {header}
        </header>
        <div css={viewport} data-navigation-section="middle" data-subnavigation={detailOpen ? "active" : undefined}>
          <div className="pstdio-nested-navigation-track">
            <section
              css={{ gridTemplateRows: "minmax(0, 1fr)" }}
              className="pstdio-nested-navigation-page"
              inert={detailOpen}
              aria-hidden={detailOpen || undefined}
            >
              <WorkbenchScroll label={label}>{primary}</WorkbenchScroll>
            </section>
            <section
              className="pstdio-nested-navigation-page"
              inert={!detailOpen}
              aria-hidden={!detailOpen || undefined}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || event.defaultPrevented) return;
                event.preventDefault();
                event.stopPropagation();
                returnToPrimary();
              }}
            >
              <div css={{ marginBlockStart: "var(--pstdio-space-lg)" }}>
                <Button ref={back} data-navigation-command="" data-variant="ghost" onClick={returnToPrimary}>
                  <ArrowLeft className="pstdio-nested-navigation-chevron" aria-hidden="true" />
                  {backLabel}
                </Button>
              </div>
              <WorkbenchScroll label={detailLabel}>{detail}</WorkbenchScroll>
            </section>
          </div>
        </div>
        {footer && <footer data-navigation-section="footer">{footer}</footer>}
      </div>
    </Panel>
  );
};
