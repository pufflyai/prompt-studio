import type { ComponentProps, MouseEvent, ReactNode } from "react";
import "./diff-viewer.css";

interface DiffBubbleProps extends Omit<ComponentProps<"span">, "onClick"> {
  fileName?: string;
  additions: number;
  deletions: number;
  additionsLabel?: ReactNode;
  deletionsLabel?: ReactNode;
  label?: ReactNode;
  variant?: "outline" | "ghost";
  size?: "default" | "small";
  onClick?: (event: MouseEvent<HTMLSpanElement>) => void;
  onClickFileLink?: () => void;
}

export const DiffBubble = (props: DiffBubbleProps) => {
  const {
    fileName,
    additions,
    deletions,
    additionsLabel,
    deletionsLabel,
    label,
    variant = "outline",
    size = "default",
    onClick,
    onClickFileLink,
    className,
    ...spanProps
  } = props;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: onClick forwards optional pointer events. The file action has its own button.
    <span
      {...spanProps}
      className={className ? `pstdio-diff-bubble ${className}` : "pstdio-diff-bubble"}
      data-diff-variant={variant}
      data-diff-size={size}
      data-clickable={Boolean(onClick) || undefined}
      onClick={onClick}
    >
      {label}
      {fileName &&
        (onClickFileLink ? (
          <button
            type="button"
            className="pstdio-diff-bubble-file"
            title={fileName}
            onClick={(event) => {
              event.stopPropagation();
              onClickFileLink();
            }}
          >
            {fileName}
          </button>
        ) : (
          <span className="pstdio-diff-bubble-file" title={fileName}>
            {fileName}
          </span>
        ))}
      <span style={{ color: "var(--pstdio-fg-success)" }}>{additionsLabel ?? `+${additions}`}</span>
      <span style={{ color: "var(--pstdio-fg-error)" }}>{deletionsLabel ?? `-${deletions}`}</span>
    </span>
  );
};
