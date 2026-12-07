import type { ReactNode } from "react";

interface SidenavFooterProps {
  children?: ReactNode;
}

export const SidenavFooter = (props: SidenavFooterProps) => {
  const { children } = props;

  if (!children) {
    return null;
  }

  return (
    <div style={{ backgroundColor: "var(--ui-background)", position: "sticky", bottom: 0, overflow: "hidden" }}>
      {children}
    </div>
  );
};
