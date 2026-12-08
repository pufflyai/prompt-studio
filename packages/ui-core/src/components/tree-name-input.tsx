/** @jsxImportSource @emotion/react */
import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { useId, useLayoutEffect, useRef, useState } from "react";

export const TreeNameInput = ({
  label,
  value,
  placeholder,
  onConfirm,
  validate,
  onCancel,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  onConfirm: (value: string) => void;
  validate?: (value: string) => string | undefined;
  onCancel: (restoreFocus: boolean) => void;
}) => {
  const field = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const errorId = useId();

  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  const input = (
    <Input
      ref={field}
      aria-label={label}
      aria-invalid={Boolean(error) || undefined}
      aria-describedby={error ? errorId : undefined}
      onChange={error ? () => setError(undefined) : undefined}
      defaultValue={value}
      placeholder={placeholder}
      css={{
        minInlineSize: 0,
        inlineSize: "100%",
        blockSize: "var(--pstdio-space-inset)",
        paddingInline: "var(--ui-spacing)",
        fontSize: "inherit",
        "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
      }}
      onClick={(event) => event.stopPropagation()}
      onBlur={() => onCancel(false)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (isComposing(event.nativeEvent)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel(true);
        }
        if (event.key === "Enter") {
          event.preventDefault();
          const text = event.currentTarget.value.trim();
          const validation = validate?.(text);
          if (validation) setError(validation);
          else onConfirm(text);
        }
      }}
    />
  );

  return validate ? (
    <div css={{ display: "grid", gap: "var(--pstdio-space-xs)", flex: 1, minInlineSize: 0 }}>
      {input}
      {error && (
        <span id={errorId} role="alert" css={{ color: "var(--pstdio-fg-error)", whiteSpace: "normal" }}>
          {error}
        </span>
      )}
    </div>
  ) : (
    input
  );
};
