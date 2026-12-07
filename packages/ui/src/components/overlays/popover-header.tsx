import type { ComponentPropsWithRef, ReactNode } from "react";
import "./popover-header.css";

export interface PopoverHeaderProps extends Omit<ComponentPropsWithRef<"div">, "title" | "children"> {
  icon: ReactNode;
  /** Use PopoverTitle for a named SDK popover. */
  title: ReactNode;
  actions?: ReactNode;
}

export const PopoverHeader = (props: PopoverHeaderProps) => {
  const { icon, title, actions, className, ...rest } = props;
  return (
    <div {...rest} className={className ? `pstdio-popover-header ${className}` : "pstdio-popover-header"}>
      <span className="pstdio-popover-header-icon" aria-hidden="true">
        {icon}
      </span>
      <div className="pstdio-popover-header-title">{title}</div>
      {actions ? <div className="pstdio-popover-header-actions">{actions}</div> : null}
    </div>
  );
};
