import { Button } from "@ui-sdk/react/button";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import * as React from "react";
import { linkifyAlertContent } from "./alert-content";
import { CopyButton } from "./copy-button";
import "./alert.css";

export interface AlertProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  status?: "info" | "success" | "warning" | "error" | "neutral";
  variant?: "subtle" | "surface" | "outline" | "solid";
  size?: "sm" | "md" | "lg";
  startElement?: React.ReactNode;
  // Recovery controls in the bottom-right footer.
  endElement?: React.ReactNode;
  title?: React.ReactNode;
  icon?: React.ReactElement;
  /** Conversation records can disable dismissal while retaining copy and recovery controls. */
  dismissible?: boolean;
  // Shows a close button that dismisses the alert.
  onClose?: () => void;
  closeLabel?: string;
  /** Compact feedback beside an action or field. */
  compact?: boolean;
}

const alertText = (content: React.ReactNode): string => {
  let text = "";
  React.Children.forEach(content, (child) => {
    if (React.isValidElement<{ children?: React.ReactNode }>(child)) text += alertText(child.props.children);
    else if (typeof child === "string" || typeof child === "number" || typeof child === "bigint") text += String(child);
  });
  return text;
};

const statusIcons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  neutral: Info,
};

const AlertBody = (props: {
  title?: React.ReactNode;
  children?: React.ReactNode;
  contentRef: React.Ref<HTMLDivElement>;
  closeLabel: string;
  onClose?: () => void;
}) => {
  const { title, children, contentRef, closeLabel, onClose } = props;
  return (
    <div className="pstdio-alert-message" data-dismissible={Boolean(onClose) || undefined}>
      <div className="pstdio-alert-scroll" data-alert-viewport>
        <div ref={contentRef} className="pstdio-alert-scroll-content">
          <div className="pstdio-alert-title">{linkifyAlertContent(title)}</div>
          {children ? <div className="pstdio-alert-description">{linkifyAlertContent(children)}</div> : null}
        </div>
      </div>
      {onClose ? (
        <Button
          className="pstdio-alert-close"
          data-variant="ghost"
          data-size="2xs"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <X size={14} aria-hidden />
        </Button>
      ) : null}
    </div>
  );
};

export const AlertMessage = React.forwardRef<HTMLDivElement, AlertProps>(function Alert(props, ref) {
  const {
    title,
    children,
    icon,
    startElement,
    endElement,
    onClose,
    closeLabel = "Dismiss",
    dismissible = true,
    compact,
    status = "info",
    size = "md",
    variant = "subtle",
    className,
    ...rest
  } = props;
  const contentRef = React.useRef<HTMLDivElement>(null);
  const isError = status === "error";
  const StatusIcon = statusIcons[status];
  const defaultDismissal = dismissible && isError && !onClose;
  const heading = defaultDismissal ? alertText(title) : "";
  const message = defaultDismissal ? alertText(children) : "";
  const [dismissed, setDismissed] = React.useState<{ heading: string; message: string }>();
  const sameError = defaultDismissal && dismissed?.heading === heading && dismissed.message === message;
  if (dismissed && !sameError) setDismissed(undefined);
  if (sameError) return null;
  const dismiss = defaultDismissal ? () => setDismissed({ heading, message }) : undefined;
  const close = dismissible ? (onClose ?? dismiss) : undefined;
  const copyable = isError && !compact;
  return (
    <div
      ref={ref}
      role={isError ? "alert" : undefined}
      {...rest}
      className={["pstdio-alert", className].filter(Boolean).join(" ")}
      data-status={status}
      data-size={compact ? "sm" : size}
      data-variant={variant}
    >
      {startElement ?? (
        <span className="pstdio-alert-indicator" aria-hidden>
          {icon ?? <StatusIcon />}
        </span>
      )}
      <div className="pstdio-alert-content">
        <AlertBody title={title} contentRef={contentRef} closeLabel={closeLabel} onClose={close}>
          {children}
        </AlertBody>
        {endElement || copyable ? (
          <div className="pstdio-alert-footer">
            {copyable ? (
              <CopyButton size="2xs" label="Copy error message" text={() => contentRef.current?.innerText ?? ""} />
            ) : null}
            {endElement}
          </div>
        ) : null}
      </div>
    </div>
  );
});
