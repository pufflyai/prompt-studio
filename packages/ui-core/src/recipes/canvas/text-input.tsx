import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { type CSSProperties, useLayoutEffect, useRef } from "react";

interface CanvasTextInputProps {
  label: string;
  initialValue: string;
  selectAll?: boolean;
  className?: string;
  style?: CSSProperties;
  onFinish: (value: string | undefined, keyboard: boolean) => void;
}

export const CanvasTextInput = ({
  label,
  initialValue,
  selectAll,
  className,
  style,
  onFinish,
}: CanvasTextInputProps) => {
  const field = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (selectAll) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [selectAll]);

  const finish = (value: string | undefined, keyboard: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onFinish(value, keyboard);
  };

  return (
    <Input
      ref={field}
      aria-label={label}
      className={className ? `pstdio-drawing-inline-text ${className}` : "pstdio-drawing-inline-text"}
      style={style}
      defaultValue={initialValue}
      onBlur={(event) => finish(event.currentTarget.value, false)}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent) || (event.key !== "Escape" && event.key !== "Enter")) return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter" ? event.currentTarget.value : undefined, true);
      }}
    />
  );
};
