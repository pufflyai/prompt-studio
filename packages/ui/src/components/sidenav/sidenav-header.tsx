import type { ReactNode } from "react";
import { PANEL_HEADER_HEIGHT } from "@/components/layout/panel-header.constants";

interface SidenavHeaderProps {
  children?: ReactNode;
}

export const SidenavHeader = (props: SidenavHeaderProps) => {
  const { children } = props;

  return (
    <div className="pstdio-sidenav-header" data-testid="sidenav-header" style={{ minHeight: PANEL_HEADER_HEIGHT }}>
      <div className="pstdio-row" style={{ minWidth: 0, flex: "1" }}>
        {children}
      </div>
    </div>
  );
};
