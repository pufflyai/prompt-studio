import { Button } from "@ui-sdk/react/button";
import { Check, CircleAlert, Copy, Info, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { PerformanceTooltip } from "./performance-tooltip";

interface PerformanceNoticeProps {
  status: "error" | "warning" | "info";
  title: string;
  children?: ReactNode;
  onClose?: () => void;
}

const icons = { error: CircleAlert, warning: TriangleAlert, info: Info };

const copyLabels = { ready: "Copy error message", copied: "Copied", failed: "Copy failed. Try again." };
const copyIcons = { ready: Copy, copied: Check, failed: CircleAlert };

export const PerformanceNotice = ({ status, title, children, onClose }: PerformanceNoticeProps) => {
  const Icon = icons[status];
  const [copyState, setCopyState] = useState<keyof typeof copyLabels>("ready");
  const CopyIcon = copyIcons[copyState];
  useEffect(() => {
    if (copyState === "ready") return;
    const timeout = setTimeout(() => setCopyState("ready"), 1500);
    return () => clearTimeout(timeout);
  }, [copyState]);

  return (
    <div className="performance-notice" data-status={status} role={status === "error" ? "alert" : undefined}>
      <Icon aria-hidden size={16} />
      <div className="performance-notice-message">
        <strong>{title}</strong>
        {children ? <div>{children}</div> : null}
      </div>
      {status === "error" ? (
        <PerformanceTooltip content={copyLabels[copyState]}>
          <Button
            data-variant="ghost"
            className="performance-icon-button"
            aria-label={copyLabels[copyState]}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(title);
                setCopyState("copied");
              } catch {
                setCopyState("failed");
              }
            }}
          >
            <CopyIcon aria-hidden />
          </Button>
        </PerformanceTooltip>
      ) : null}
      {onClose ? (
        <Button data-variant="ghost" className="performance-icon-button" aria-label="Dismiss" onClick={onClose}>
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
};
