import { Button } from "@ui-sdk/react/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { type ComponentProps, forwardRef, type ReactNode } from "react";
import "./progress-button.css";

export interface ProgressButtonProps extends Omit<ComponentProps<typeof Button>, "className" | "children"> {
  className?: string;
  children?: ReactNode;
  size?: "2xs" | "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
  variant?: "primary" | "solid" | "subtle" | "outline" | "ghost" | "plain" | "destructive" | "destructive-ghost";
  loading?: boolean;
  loadingText?: ReactNode;
  progress?: { value: number | null; max?: number; label: string };
  status?: "queued" | "running" | "success" | "error";
}

export const ProgressButton = forwardRef<HTMLButtonElement, ProgressButtonProps>(function ProgressButton(props, ref) {
  const { progress, status, children, className, size, variant, loading, loadingText, disabled, ...rest } = props;
  return (
    <Button
      ref={ref}
      className={className ? `pstdio-progress-button ${className}` : "pstdio-progress-button"}
      data-size={size}
      data-variant={variant === "primary" ? "solid" : variant}
      data-status={status}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && loadingText ? loadingText : children}
      {progress && (
        <Progress
          render={<span />}
          className="pstdio-progress-button-meter"
          value={progress.value}
          max={progress.max}
          aria-label={progress.label}
        >
          <ProgressTrack render={<span />}>
            <ProgressIndicator render={<span />} />
          </ProgressTrack>
        </Progress>
      )}
    </Button>
  );
});
