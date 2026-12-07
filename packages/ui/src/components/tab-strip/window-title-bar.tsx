import type { ReactNode } from "react";
import "./window-title-bar.css";

export interface WindowTitleBarProps {
  platform: string;
  children?: ReactNode;
  /** Controls aligned to the trailing edge, before the native window controls. */
  actions?: ReactNode;
}

export const WindowTitleBar = (props: WindowTitleBarProps) => {
  const { platform, children, actions } = props;
  return (
    <div data-window-title-bar data-window-controls={platform === "darwin" ? "mac" : "overlay"}>
      <div className="ps-window-title-bar__content">
        {children}
        {actions && <div className="ps-window-title-bar__actions">{actions}</div>}
      </div>
    </div>
  );
};
