import type { ComponentPropsWithRef, CSSProperties, ReactNode } from "react";
import "./attached-panels.css";

interface AttachedPanelProps extends ComponentPropsWithRef<"div"> {
  header?: ReactNode;
  resizable?: boolean;
  width?: CSSProperties["width"];
  minWidth?: CSSProperties["minWidth"];
}

export const AttachedPanel = (props: AttachedPanelProps) => {
  const { children, header, width = "28rem", minWidth, resizable = false, style, className, ...rest } = props;
  return (
    <div
      {...rest}
      className={className ? `pstdio-attached-panel ${className}` : "pstdio-attached-panel"}
      style={{ width: resizable ? "100%" : width, minWidth: minWidth ?? (resizable ? "20rem" : width), ...style }}
    >
      {header}
      <div className="pstdio-attached-panel-body">{children}</div>
    </div>
  );
};
