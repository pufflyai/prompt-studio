import { ScrollArea } from "@pstdio/ui";
import type { ReactNode } from "react";

interface PageContentLayoutProps {
  header: ReactNode;
  children: ReactNode;
  testId?: string;
}

/** A page owns its body viewport; controls in its header remain reachable during scrolling. */
export const PageContentLayout = (props: PageContentLayoutProps) => {
  const { header, children, testId } = props;
  return (
    <div
      data-testid={testId}
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", minHeight: 0, overflow: "hidden", contain: "size" }}
    >
      <div style={{ flexShrink: "0" }}>{header}</div>
      <ScrollArea
        contentProps={{ style: { paddingBottom: "var(--pstdio-space-lg)" } }}
        data-testid="page-body-scroll"
        style={{ flex: 1, minHeight: 0 }}
      >
        {children}
      </ScrollArea>
    </div>
  );
};
