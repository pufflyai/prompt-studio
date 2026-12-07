import { Button } from "@ui-sdk/react/button";
import { AlertTriangle, X } from "lucide-react";
import type { ComponentPropsWithRef, CSSProperties, KeyboardEvent, ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { getFileTypeIcon } from "@/utils/get-file-type-icon";
import "./resource-badge.css";

export interface MissingResourceBadgeProps {
  referenceId: string;
  onRemove?: (referenceId: string) => void;
}

/** Shown when a reference points to a resource that no longer exists. */
export const MissingResourceBadge = ({ referenceId, onRemove }: MissingResourceBadgeProps) => (
  <span className="pstdio-missing-resource-badge">
    <AlertTriangle size={14} aria-hidden />
    <span className="pstdio-resource-badge-label">Missing Reference</span>
    {onRemove && (
      <Button
        data-size="2xs"
        data-variant="ghost"
        aria-label="Remove reference"
        onClick={(event) => {
          event.stopPropagation();
          onRemove(referenceId);
        }}
      >
        <X size={12} aria-hidden />
      </Button>
    )}
  </span>
);

export type ResourceBadgeSize = "sm" | "md";
export type ResourceBadgeTone = "neutral" | "accent";

export interface ResourceBadgeProps extends Omit<ComponentPropsWithRef<"span">, "onSelect"> {
  fileName: string;
  onRemove?: (fileName: string) => void;
  onSelect?: (fileName: string) => void;
  size?: ResourceBadgeSize;
  tone?: ResourceBadgeTone;
  icon?: ReactNode;
  tooltip?: string | false;
  cursor?: CSSProperties["cursor"];
}

export const ResourceBadge = (props: ResourceBadgeProps) => {
  const {
    fileName,
    onSelect,
    onRemove,
    size = "md",
    tone = "neutral",
    icon,
    tooltip,
    style,
    cursor,
    className,
    onClick,
    onKeyDown,
    role,
    tabIndex,
    ...rest
  } = props;
  const FileIcon = getFileTypeIcon(fileName);
  const content = (
    <>
      <span className="pstdio-resource-badge-icon">
        {icon ?? <FileIcon size={size === "sm" ? 12 : 14} aria-hidden />}
      </span>
      <Tooltip content={tooltip ?? fileName} disabled={tooltip === false}>
        <span className="pstdio-resource-badge-label">{fileName}</span>
      </Tooltip>
    </>
  );
  const hasSeparateAction = Boolean(onSelect && onRemove && role === undefined);
  const rootRole = role ?? (onSelect && !hasSeparateAction ? "button" : undefined);
  const selectFromKeyboard = (event: KeyboardEvent<HTMLSpanElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.target !== event.currentTarget || rootRole !== "button") return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    onSelect?.(fileName);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The selectable badge supplies a button role, focus and keyboard activation. Static badges stop event propagation.
    <span
      {...rest}
      className={["pstdio-resource-badge", className].filter(Boolean).join(" ")}
      data-size={size}
      data-tone={tone}
      data-selectable={Boolean(onSelect) || undefined}
      style={{ cursor, ...style }}
      role={rootRole}
      tabIndex={tabIndex ?? (rootRole === "button" ? 0 : undefined)}
      onClick={
        onClick ??
        ((event) => {
          event.stopPropagation();
          onSelect?.(fileName);
        })
      }
      onKeyDown={selectFromKeyboard}
    >
      {hasSeparateAction ? (
        <Button
          data-variant="ghost"
          className="pstdio-resource-badge-select"
          onClick={(event) => {
            event.stopPropagation();
            onSelect?.(fileName);
          }}
        >
          {content}
        </Button>
      ) : (
        content
      )}
      {onRemove && (
        <Button
          data-size="2xs"
          data-variant="ghost"
          aria-label={`Remove ${fileName}`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove(fileName);
          }}
        >
          <X size={12} aria-hidden />
        </Button>
      )}
    </span>
  );
};
