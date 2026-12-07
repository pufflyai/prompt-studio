import { Button as SdkButton } from "@ui-sdk/react/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { ArrowUpCircle, CircleAlert, Clock, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "../../../shared/components/spinner";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionConflictPopover } from "./extension-conflict-popover";

interface ExtensionActionButtonProps extends Omit<ComponentProps<typeof SdkButton>, "children" | "onClick"> {
  children?: ReactNode;
  size?: "2xs" | "xs" | "sm";
  variant?: "primary" | "outline";
  progress?: { value: number | null; max?: number; label: string };
  action?: ExtensionActionState;
  onAction?: () => void;
  onDismiss?: (action: ExtensionActionState) => void;
  onRetry?: () => void;
  retryLabel?: string;
  icon?: ReactNode;
  compact?: boolean;
}

export const ExtensionActionButton = (props: ExtensionActionButtonProps) => {
  const {
    action,
    onAction,
    onDismiss,
    onRetry,
    retryLabel,
    icon = <ArrowUpCircle />,
    compact,
    children,
    disabled,
    progress,
    size = "sm",
    variant = "outline",
    ...rest
  } = props;
  const { t } = useTranslation("projects");
  const running = action?.status === "running";
  const queued = action?.status === "queued";
  const failed = action?.status === "error";
  const retryAction = action?.retryable === false ? undefined : onRetry;
  const label = action?.label;
  const retry = retryLabel ?? t("projectSettings.extensionsPanel.feedback.retry", "Retry");
  const { error, name } = actionDescription(action);
  const canRetry = failed && retryAction;
  if (failed && action.needsReview) return <ExtensionConflictPopover action={action} onResolve={retryAction} />;
  return (
    <div className="extension-action-group" data-compact={compact || undefined} data-testid="extension-action-group">
      <SdkButton
        {...rest}
        data-size={size === "2xs" ? "xs" : size}
        data-variant={variant === "primary" ? "solid" : "outline"}
        data-status={action?.status}
        disabled={disabled || running || queued || (failed && !retryAction)}
        aria-busy={running || undefined}
        aria-label={canRetry ? `${name} · ${retry}` : name}
        aria-live="polite"
        aria-atomic="true"
        onClick={failed ? retryAction : onAction}
      >
        <ActionIcon status={action?.status} icon={icon} />
        <span title={compact ? name : undefined}>
          {label ?? children}
          {error && <span role="alert"> · {error}</span>}
          {canRetry && ` · ${retry}`}
        </span>
        {progress && (
          <Progress value={progress.value} max={progress.max} aria-label={progress.label}>
            <ProgressTrack>
              <ProgressIndicator />
            </ProgressTrack>
          </Progress>
        )}
      </SdkButton>
      {failed && onDismiss && (
        <SdkButton
          aria-label={`${t("projectSettings.extensionsPanel.feedback.dismiss", "Dismiss")} ${action.label}`}
          onClick={() => onDismiss(action)}
          data-testid="extension-action-dismiss"
          style={{ height: "auto", flexShrink: 0 }}
        >
          <X />
        </SdkButton>
      )}
    </div>
  );
};

const ActionIcon = ({ status, icon }: { status?: ExtensionActionState["status"]; icon: ReactNode }) => {
  if (status === "running") return <Spinner style={{ fontSize: 12 }} />;
  if (status === "queued") return <Clock />;
  if (status === "error") return <CircleAlert />;
  return icon;
};

const actionDescription = (action?: ExtensionActionState) => {
  const error = action?.error !== action?.label ? action?.error : undefined;
  return { error, name: error ? `${action?.label}: ${error}` : action?.label };
};
