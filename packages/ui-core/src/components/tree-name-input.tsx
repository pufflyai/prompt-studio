/** @jsxImportSource @emotion/react */
import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { useLayoutEffect, useRef } from "react";

export const TreeNameInput = ({
  label,
  value,
  placeholder,
  onConfirm,
  onCancel,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  onConfirm: (value: string) => void;
  onCancel: (restoreFocus: boolean) => void;
}) => {
  const field = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  return (
    <Input
      ref={field}
      aria-label={label}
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
          onConfirm(event.currentTarget.value.trim());
        }
      }}
    />
  );
};
