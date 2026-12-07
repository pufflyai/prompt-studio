import type { ComponentPropsWithRef, ReactNode } from "react";
import "./empty-state.css";

/** Empty-state message with optional icon, description, and follow-up actions. */
export interface EmptyStateProps extends ComponentPropsWithRef<"div"> {
  /** Primary empty-state message. Omit it when the icon alone says enough, such as while loading. */
  title?: string;
  /** Supporting explanation shown below the title. */
  description?: string;
  /** Decorative or semantic icon shown above the message. */
  icon?: ReactNode;
  size?: "sm" | "md" | "lg";
}

export const EmptyState = (props: EmptyStateProps) => {
  const { title, description, icon, children, className, size = "md", ...rest } = props;
  return (
    <div {...rest} className={["pstdio-empty-state", className].filter(Boolean).join(" ")} data-size={size}>
      {icon && <div className="pstdio-empty-state-indicator">{icon}</div>}
      {title || description ? (
        <div className="pstdio-empty-state-message">
          {title ? <h3>{title}</h3> : null}
          {description ? <p>{description}</p> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
};
