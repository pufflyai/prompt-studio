import { Button } from "@ui-sdk/react/button";
import { Check, Copy } from "lucide-react";
import type { ComponentProps } from "react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./tooltip";

export interface CopyButtonProps extends Omit<ComponentProps<typeof Button>, "children" | "onClick"> {
  text: string | (() => string);
  label?: string;
  size?: "2xs" | "xs" | "sm" | "md" | "lg";
  onCopy?: () => void;
  onCopyError?: (error: unknown) => void;
}

/** Webviews must declare clipboard.write. Copy from a click so browser activation is preserved. */
export const CopyButton = (props: CopyButtonProps) => {
  const { text, label = "Copy", onCopy, onCopyError, disabled, size = "sm", ...rest } = props;
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
      setState("copied");
      onCopy?.();
    } catch (error) {
      setState("failed");
      onCopyError?.(error);
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("ready"), 1500);
  };
  let status = label;
  if (state === "copied") status = "Copied";
  if (state === "failed") status = "Copy failed. Try again.";
  return (
    <Tooltip content={status} closeDelay={150}>
      <Button
        data-variant="ghost"
        data-size={size}
        {...rest}
        aria-label={status}
        disabled={disabled || !text}
        onClick={copy}
      >
        {state === "copied" ? <Check /> : <Copy />}
      </Button>
    </Tooltip>
  );
};
