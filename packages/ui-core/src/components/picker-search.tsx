/** @jsxImportSource @emotion/react */

import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { Search, X } from "lucide-react";
import { useRef } from "react";
import { IconButton } from "./icon-button";

export const PickerSearch = ({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}) => {
  const field = useRef<HTMLInputElement>(null);

  return (
    <div
      css={{
        display: "flex",
        alignItems: "center",
        gap: "var(--ui-spacing)",
        paddingInline: "var(--pstdio-space-md)",
        borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
        "&:focus-within": {
          outline: "var(--pstdio-focus-width) solid var(--ui-ring)",
          outlineOffset: "var(--pstdio-focus-inset)",
        },
        "& > svg": { color: "var(--ui-muted-foreground)", flexShrink: 0 },
      }}
    >
      <Search data-pstdio-icon="base" aria-hidden="true" />
      <Input
        ref={field}
        aria-label={label}
        placeholder={placeholder ?? label}
        autoComplete="off"
        value={value}
        css={{
          flex: 1,
          minInlineSize: 0,
          border: 0,
          background: "transparent",
          paddingInline: "var(--ui-spacing)",
          "&:focus-visible": { outline: "none" },
        }}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !value || isComposing(event.nativeEvent)) return;
          event.preventDefault();
          event.stopPropagation();
          onChange("");
        }}
      />
      {value && (
        <IconButton
          aria-label="Clear search"
          className="pstdio-action-quiet"
          css={[{ paddingInline: 0 }]}
          onClick={() => {
            onChange("");
            field.current?.focus();
          }}
        >
          <X aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
};
